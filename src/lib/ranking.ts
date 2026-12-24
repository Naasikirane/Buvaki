import { Post } from '../types';
import { getTimestampEpoch } from './timeUtils';
import type { WatchHistoryEntry } from './watchHistory';

export type RankingMode = 'for-you' | 'latest' | 'local' | 'related';

export interface RankingContext {
  mode: RankingMode;
  userCountry?: string | null;
  userLanguage?: string | null;
  followingIds?: string[];
  savedPostIds?: string[];
  watchHistory?: WatchHistoryEntry[];
  currentPost?: Post | null;
  now?: number;
}

export interface RankingWeights {
  engagementMax: number;
  freshnessMax: number;
  freshnessHalfLifeDays: number;
  countryExact: number;
  regionMatch: number;
  languageMatch: number;
  followCreator: number;
  historyCreatorMax: number;
  historyKeywordMax: number;
  relatedKeywordWeight: number;
  relatedCategoryMatch: number;
  relatedSameCreator: number;
  recentWatchPenalty: number;
  olderWatchPenalty: number;
  alreadySavedPenalty: number;
  diversityRepeatPenalty: number;
}

export const DEFAULT_WEIGHTS: RankingWeights = {
  engagementMax: 35,
  freshnessMax: 30,
  freshnessHalfLifeDays: 7,
  countryExact: 20,
  regionMatch: 10,
  languageMatch: 10,
  followCreator: 30,
  historyCreatorMax: 14,
  historyKeywordMax: 11,
  relatedKeywordWeight: 12,
  relatedCategoryMatch: 20,
  relatedSameCreator: 12,
  recentWatchPenalty: -18,
  olderWatchPenalty: -6,
  alreadySavedPenalty: -8,
  diversityRepeatPenalty: 10,
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'you', 'are',
  'was', 'were', 'have', 'has', 'had', 'not', 'but', 'all', 'can', 'her',
  'his', 'its', 'our', 'out', 'who', 'get', 'how', 'new', 'now', 'way',
  'may', 'one', 'two', 'more', 'about', 'what', 'when', 'where', 'which',
  'into', 'over', 'just', 'like', 'video', 'watch', 'full', 'official',
  'very', 'some', 'them', 'then', 'than', 'also', 'been', 'will', 'only',
]);

// Broad regional clusters for soft geographic fallback when exact country has few posts
const REGION_GROUPS: string[][] = [
  ['KE', 'UG', 'TZ', 'RW', 'BI', 'ET', 'SS', 'SO', 'CD'], // East & Central Africa
  ['NG', 'GH', 'SN', 'CI', 'CM'], // West Africa
  ['ZA', 'ZM', 'ZW', 'MZ', 'BW', 'NA'], // Southern Africa
  ['EG', 'MA', 'DZ', 'TN', 'LY'], // North Africa
  ['US', 'CA'], // North America
  ['MX', 'BR', 'AR', 'CO', 'PE', 'CL'], // Latin America
  ['GB', 'IE', 'FR', 'DE', 'ES', 'IT', 'NL', 'BE', 'CH', 'AT', 'SE', 'NO', 'DK', 'FI', 'PL', 'PT', 'GR'], // Europe
  ['AE', 'SA', 'QA', 'KW', 'OM', 'BH', 'JO', 'IL', 'TR'], // Middle East
  ['IN', 'PK', 'BD', 'LK', 'NP'], // South Asia
  ['SG', 'MY', 'ID', 'PH', 'TH', 'VN'], // Southeast Asia
  ['JP', 'KR', 'CN', 'HK', 'TW'], // East Asia
  ['AU', 'NZ'], // Oceania
];

const COUNTRY_TO_REGION = new Map<string, number>();
REGION_GROUPS.forEach((group, idx) => {
  group.forEach((code) => COUNTRY_TO_REGION.set(code, idx));
});

export function normalizeCountryCode(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper) || upper === 'XX' || upper === 'T1' || upper === 'ZZ') {
    return null;
  }
  return upper;
}

export function normalizeLanguageCode(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const primary = raw.trim().toLowerCase().split(/[-_]/)[0];
  if (!/^[a-z]{2,3}$/.test(primary)) return null;
  return primary;
}

export function getUserPrimaryLanguage(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const saved = window.localStorage.getItem('buvaki_selected_lang');
    const parsedSaved = normalizeLanguageCode(saved);
    if (parsedSaved) return parsedSaved;
  } catch {
    // Ignore storage errors
  }
  try {
    return normalizeLanguageCode(navigator.language || null);
  } catch {
    return null;
  }
}

export function extractKeywords(input: {
  title?: string;
  content?: string;
  tags?: string[];
} | null | undefined): Set<string> {
  if (!input) return new Set();
  const raw = [input.title, input.content, ...(input.tags || [])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const words = raw.match(/[a-z0-9]{3,}/g) || [];
  const result = new Set<string>();
  for (const w of words) {
    if (!STOP_WORDS.has(w)) result.add(w);
  }
  return result;
}

function getPostEpoch(post: Post): number {
  return post.createdAtEpoch || getTimestampEpoch(post.createdAt || post.timestamp);
}

export function getEngagementScore(post: Post, maxPts = DEFAULT_WEIGHTS.engagementMax): number {
  const likes = Math.max(0, post.score || 0);
  const views = Math.max(0, post.viewsCount || 0);
  const comments = Math.max(0, post.commentCount || 0);
  const bookmarks = Math.max(0, post.bookmarkCount || 0);
  const shares = Math.max(0, post.shareCount || 0);
  const downloads = Math.max(0, post.downloadCount || 0);
  const raw =
    likes * 4 +
    comments * 5 +
    bookmarks * 6 +
    shares * 5 +
    downloads * 4 +
    Math.log10(views + 1) * 10;
  return Math.min(maxPts, Math.log10(raw + 1) * 14);
}

function getFreshnessScore(post: Post, now: number, w = DEFAULT_WEIGHTS): number {
  const epoch = getPostEpoch(post);
  const ageDays = Math.max(0, (now - epoch) / 86_400_000);
  return w.freshnessMax / (1 + ageDays / w.freshnessHalfLifeDays);
}

function getGeoScore(
  postCountry: string | null,
  userCountry: string | null,
  exactPts: number,
  regionPts: number
): number {
  if (!postCountry || !userCountry) return 0;
  if (postCountry === userCountry) return exactPts;
  const postRegion = COUNTRY_TO_REGION.get(postCountry);
  const userRegion = COUNTRY_TO_REGION.get(userCountry);
  if (postRegion !== undefined && postRegion === userRegion) return regionPts;
  return 0;
}

interface HistorySignals {
  watchedAtById: Map<string, number>;
  creatorAffinity: Map<string, number>;
  keywordAffinity: Map<string, number>;
}

function buildHistorySignals(history: WatchHistoryEntry[], now: number): HistorySignals {
  const watchedAtById = new Map<string, number>();
  const creatorAffinity = new Map<string, number>();
  const keywordAffinity = new Map<string, number>();

  const recent = history.slice(0, 30);
  for (const entry of recent) {
    if (!watchedAtById.has(entry.id)) {
      watchedAtById.set(entry.id, entry.watchedAt);
    }
    const ageDays = Math.max(0, (now - entry.watchedAt) / 86_400_000);
    const recencyWeight = 1 / (1 + ageDays / 10);

    const creatorId = entry.authorId || entry.author?.id || '';
    if (creatorId) {
      creatorAffinity.set(
        creatorId,
        (creatorAffinity.get(creatorId) || 0) + 4 * recencyWeight
      );
    }

    const kws = extractKeywords({ title: entry.title, tags: entry.tags });
    for (const kw of kws) {
      keywordAffinity.set(kw, (keywordAffinity.get(kw) || 0) + 1.5 * recencyWeight);
    }
  }

  return { watchedAtById, creatorAffinity, keywordAffinity };
}

/**
 * Computes a deterministic, weighted ranking score for a single post.
 */
function scorePost(
  post: Post,
  ctx: RankingContext,
  sets: {
    userCountry: string | null;
    userLanguage: string | null;
    followingSet: Set<string>;
    savedSet: Set<string>;
    currentKeywords: Set<string>;
    currentSub: string;
    currentAuthorId: string;
    historySignals: HistorySignals;
  },
  now: number,
  w: RankingWeights
): number {
  const authorId = post.authorId || post.author?.id || '';
  const postCountry = normalizeCountryCode(post.country);
  const postLanguage = normalizeLanguageCode(post.language);

  const engagement = getEngagementScore(post, w.engagementMax);
  const freshness = getFreshnessScore(post, now, w);

  if (ctx.mode === 'related') {
    let score = 0;
    const pKeywords = extractKeywords(post);
    let overlap = 0;
    for (const kw of sets.currentKeywords) {
      if (pKeywords.has(kw)) overlap++;
    }
    score += Math.min(60, overlap * w.relatedKeywordWeight);

    const pSub = (post.category || post.subBuvakiId || post.subBuvakiName || '').toLowerCase();
    if (sets.currentSub && pSub && sets.currentSub === pSub) {
      score += w.relatedCategoryMatch;
    }
    if (sets.currentAuthorId && authorId === sets.currentAuthorId) {
      score += w.relatedSameCreator;
    }
    score += getGeoScore(postCountry, sets.userCountry, w.countryExact * 0.4, w.regionMatch * 0.4);
    if (postLanguage && sets.userLanguage && postLanguage === sets.userLanguage) {
      score += w.languageMatch * 0.5;
    }
    score += engagement * 0.35 + freshness * 0.15;

    const watchedAt = sets.historySignals.watchedAtById.get(post.id);
    if (watchedAt && now - watchedAt < 86_400_000) {
      score += w.recentWatchPenalty * 0.5;
    }
    return score;
  }

  // 'for-you' and 'local' weighted ranking score
  const isLocalMode = ctx.mode === 'local';
  let score = engagement + freshness;

  score += getGeoScore(
    postCountry,
    sets.userCountry,
    isLocalMode ? 55 : w.countryExact,
    isLocalMode ? 28 : w.regionMatch
  );

  if (postLanguage && sets.userLanguage && postLanguage === sets.userLanguage) {
    score += w.languageMatch;
  }

  if (authorId && sets.followingSet.has(authorId)) {
    score += w.followCreator;
  }

  // Watch history creator & topic affinity
  if (authorId) {
    const creatorBoost = sets.historySignals.creatorAffinity.get(authorId) || 0;
    score += Math.min(w.historyCreatorMax, creatorBoost);
  }
  const pKeywords = extractKeywords(post);
  let kwBoost = 0;
  for (const kw of pKeywords) {
    kwBoost += sets.historySignals.keywordAffinity.get(kw) || 0;
  }
  score += Math.min(w.historyKeywordMax, kwBoost);

  // Novelty & discovery dampening
  const watchedAt = sets.historySignals.watchedAtById.get(post.id);
  if (watchedAt !== undefined) {
    const ageHours = (now - watchedAt) / 3_600_000;
    score += ageHours < 24 ? w.recentWatchPenalty : w.olderWatchPenalty;
  }
  if (sets.savedSet.has(post.id)) {
    score += w.alreadySavedPenalty;
  }

  return score;
}

/**
 * Deterministic soft diversity reranking so a single creator does not dominate
 * consecutive slots at the top of the feed when other creators are available.
 */
function applyAuthorDiversity(
  scored: Array<{ post: Post; score: number }>,
  penaltyPerRecent: number
): Post[] {
  if (scored.length <= 2) return scored.map((s) => s.post);

  const remaining = [...scored];
  const result: Post[] = [];
  const authorCounts = new Map<string, number>();

  while (remaining.length > 0) {
    const windowSize = Math.min(remaining.length, 10);
    let bestIdx = 0;
    let bestAdjusted = -Infinity;
    const prevAuthor = result.length > 0
      ? result[result.length - 1].authorId || result[result.length - 1].author?.id || ''
      : '';

    for (let i = 0; i < windowSize; i++) {
      const candidate = remaining[i];
      const authorId = candidate.post.authorId || candidate.post.author?.id || '';
      const seenCount = authorId ? authorCounts.get(authorId) || 0 : 0;
      const adjacentPenalty = authorId && authorId === prevAuthor ? penaltyPerRecent : 0;
      const repeatPenalty = seenCount * (penaltyPerRecent * 0.45);
      const adjusted = candidate.score - adjacentPenalty - repeatPenalty;
      if (adjusted > bestAdjusted) {
        bestAdjusted = adjusted;
        bestIdx = i;
      }
    }

    const [picked] = remaining.splice(bestIdx, 1);
    result.push(picked.post);
    const pickedAuthor = picked.post.authorId || picked.post.author?.id || '';
    if (pickedAuthor) {
      authorCounts.set(pickedAuthor, (authorCounts.get(pickedAuthor) || 0) + 1);
    }
  }

  return result;
}

export function rankPosts(
  posts: Post[],
  ctx: RankingContext,
  weights: RankingWeights = DEFAULT_WEIGHTS
): Post[] {
  if (posts.length <= 1) return [...posts];

  if (ctx.mode === 'latest') {
    return [...posts].sort((a, b) => getPostEpoch(b) - getPostEpoch(a));
  }

  const now = ctx.now ?? Date.now();
  const sets = {
    userCountry: normalizeCountryCode(ctx.userCountry),
    userLanguage: normalizeLanguageCode(ctx.userLanguage),
    followingSet: new Set(ctx.followingIds || []),
    savedSet: new Set(ctx.savedPostIds || []),
    currentKeywords: extractKeywords(ctx.currentPost),
    currentSub: (
      ctx.currentPost?.category ||
      ctx.currentPost?.subBuvakiId ||
      ctx.currentPost?.subBuvakiName ||
      ''
    ).toLowerCase(),
    currentAuthorId: ctx.currentPost?.authorId || ctx.currentPost?.author?.id || '',
    historySignals: buildHistorySignals(ctx.watchHistory || [], now),
  };

  const scored = posts
    .map((post) => ({
      post,
      score: scorePost(post, ctx, sets, now, weights),
      epoch: getPostEpoch(post),
    }))
    .sort((a, b) => {
      if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
      return b.epoch - a.epoch;
    });

  if (ctx.mode === 'for-you' || ctx.mode === 'local') {
    return applyAuthorDiversity(scored, weights.diversityRepeatPenalty);
  }

  return scored.map((s) => s.post);
}
