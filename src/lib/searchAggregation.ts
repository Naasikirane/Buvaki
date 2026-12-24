import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  orderBy,
  query as firestoreQuery,
  setDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface AggregatedSearchEntry {
  id: string;
  query: string;
  normalized: string;
  terms: string[];
  count: number;
  lastSearchedAt: number;
  country?: string;
}

export interface SearchSuggestionItem {
  id: string;
  text: string;
  normalized: string;
  source: 'recent' | 'community';
  count?: number;
}

const RECENT_SEARCHES_KEY = 'buvaki_recent_searches_v1';
const COMMUNITY_CACHE_KEY = 'buvaki_community_searches_v1';
const SESSION_RECORDED_PREFIX = 'buvaki_srch_rec_';
const MAX_RECENT_SEARCHES = 20;
const COMMUNITY_CACHE_TTL_MS = 5 * 60_000;
const MIN_COMMUNITY_COUNT = 2;
const MAX_QUERY_LENGTH = 80;
const MAX_TERMS = 12;

let memoryCache: AggregatedSearchEntry[] | null = null;
let memoryCacheFetchedAt = 0;
let inFlightFetch: Promise<AggregatedSearchEntry[]> | null = null;

function looksSensitive(raw: string): boolean {
  // Skip emails, URLs, and long numeric sequences (phone numbers / IDs)
  if (/[^\s@]+@[^\s@]+\.[^\s@]+/.test(raw)) return true;
  if (/https?:\/\/|www\./i.test(raw)) return true;
  if (/\d{6,}/.test(raw.replace(/[\s\-()+]/g, ''))) return true;
  return false;
}

export function normalizeSearchPhrase(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, MAX_QUERY_LENGTH);
}

function cleanDisplayQuery(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_QUERY_LENGTH);
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function toSearchDocId(normalized: string): string {
  const asciiSlug = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, MAX_QUERY_LENGTH);
  if (asciiSlug.length >= 2) return asciiSlug;
  return `q_${fnv1aHex(normalized)}`;
}

export function extractSearchTerms(normalized: string): string[] {
  const parts = normalized
    .split(/[\s'-]+/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  const unique: string[] = [];
  for (const p of parts) {
    if (!unique.includes(p)) unique.push(p);
    if (unique.length >= MAX_TERMS) break;
  }
  if (unique.length === 0 && normalized.length >= 2) {
    unique.push(normalized.slice(0, 32));
  }
  return unique;
}

export function getRecentSearches(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s): s is string => typeof s === 'string' && s.trim().length >= 2)
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

function saveRecentSearchLocal(displayQuery: string, normalized: string): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  const existing = getRecentSearches().filter(
    (item) => normalizeSearchPhrase(item) !== normalized
  );
  const next = [displayQuery, ...existing].slice(0, MAX_RECENT_SEARCHES);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function removeRecentSearch(target: string): string[] {
  const norm = normalizeSearchPhrase(target);
  const next = getRecentSearches().filter((item) => normalizeSearchPhrase(item) !== norm);
  try {
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

function readCommunityCache(): AggregatedSearchEntry[] | null {
  if (memoryCache && Date.now() - memoryCacheFetchedAt < COMMUNITY_CACHE_TTL_MS) {
    return memoryCache;
  }
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(COMMUNITY_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { fetchedAt?: number; items?: AggregatedSearchEntry[] };
    if (
      parsed &&
      typeof parsed.fetchedAt === 'number' &&
      Date.now() - parsed.fetchedAt < COMMUNITY_CACHE_TTL_MS &&
      Array.isArray(parsed.items)
    ) {
      memoryCache = parsed.items;
      memoryCacheFetchedAt = parsed.fetchedAt;
      return parsed.items;
    }
  } catch {
    // Ignore invalid cache
  }
  return null;
}

function writeCommunityCache(items: AggregatedSearchEntry[]): void {
  const now = Date.now();
  memoryCache = items;
  memoryCacheFetchedAt = now;
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.setItem(
      COMMUNITY_CACHE_KEY,
      JSON.stringify({ fetchedAt: now, items })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchCommunitySearches(force = false): Promise<AggregatedSearchEntry[]> {
  if (!force) {
    const cached = readCommunityCache();
    if (cached) return cached;
  }
  if (inFlightFetch) return inFlightFetch;

  inFlightFetch = (async () => {
    try {
      const q = firestoreQuery(
        collection(db, 'searchQueries'),
        orderBy('count', 'desc'),
        limit(80)
      );
      const snap = await getDocs(q);
      const items: AggregatedSearchEntry[] = snap.docs
        .map((d) => {
          const data = d.data();
          return {
            id: d.id,
            query: typeof data.query === 'string' ? data.query : d.id,
            normalized:
              typeof data.normalized === 'string' ? data.normalized : normalizeSearchPhrase(d.id),
            terms: Array.isArray(data.terms)
              ? data.terms.filter((t): t is string => typeof t === 'string')
              : extractSearchTerms(String(data.normalized || d.id)),
            count: typeof data.count === 'number' ? data.count : 0,
            lastSearchedAt:
              typeof data.lastSearchedAt === 'number' ? data.lastSearchedAt : 0,
            country: typeof data.country === 'string' ? data.country : undefined,
          };
        })
        .filter((item) => item.normalized.length >= 2 && item.count >= 1);

      writeCommunityCache(items);
      return items;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'searchQueries');
      return memoryCache || [];
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

/**
 * Records a submitted search phrase locally and aggregates it in Firestore.
 * Deduplicates repeats within the same browser session to protect write quota.
 */
export async function recordSearchQuery(
  rawQuery: string,
  countryCode?: string | null
): Promise<string[]> {
  const display = cleanDisplayQuery(rawQuery);
  const normalized = normalizeSearchPhrase(display);
  if (normalized.length < 2 || looksSensitive(rawQuery)) {
    return getRecentSearches();
  }

  const nextRecent = saveRecentSearchLocal(display, normalized);
  const docId = toSearchDocId(normalized);
  const sessionKey = `${SESSION_RECORDED_PREFIX}${docId}`;

  try {
    if (typeof window !== 'undefined' && window.sessionStorage?.getItem(sessionKey)) {
      return nextRecent;
    }
    window.sessionStorage?.setItem(sessionKey, '1');
  } catch {
    // Proceed even if sessionStorage is unavailable
  }

  const terms = extractSearchTerms(normalized);
  const validCountry =
    typeof countryCode === 'string' && /^[A-Z]{2}$/.test(countryCode.trim().toUpperCase())
      ? countryCode.trim().toUpperCase()
      : null;

  const payload: Record<string, unknown> = {
    query: display,
    normalized,
    terms,
    count: increment(1),
    lastSearchedAt: Date.now(),
  };
  if (validCountry) {
    payload.country = validCountry;
  }

  try {
    await setDoc(doc(db, 'searchQueries', docId), payload, { merge: true });
    // Optimistically update in-memory cache so UI stays responsive without extra reads
    if (memoryCache) {
      const idx = memoryCache.findIndex((i) => i.id === docId);
      if (idx >= 0) {
        memoryCache[idx] = {
          ...memoryCache[idx],
          count: memoryCache[idx].count + 1,
          lastSearchedAt: Date.now(),
        };
      } else {
        memoryCache = [
          {
            id: docId,
            query: display,
            normalized,
            terms,
            count: 1,
            lastSearchedAt: Date.now(),
            country: validCountry || undefined,
          },
          ...memoryCache,
        ];
      }
      writeCommunityCache(memoryCache);
    }
  } catch (err) {
    // Clear session guard on failure so a later submit can retry
    try {
      window.sessionStorage?.removeItem(sessionKey);
    } catch {
      // Ignore
    }
    handleFirestoreError(err, OperationType.WRITE, `searchQueries/${docId}`);
  }

  return nextRecent;
}

/**
 * Combines the user's local recent searches with aggregated community searches
 * that share wording, ranked by prefix match, word overlap, popularity, recency, and country.
 */
export function buildSearchSuggestions(params: {
  input: string;
  recentSearches: string[];
  communitySearches: AggregatedSearchEntry[];
  userCountry?: string | null;
  maxItems?: number;
}): SearchSuggestionItem[] {
  const {
    input,
    recentSearches,
    communitySearches,
    userCountry = null,
    maxItems = 8,
  } = params;

  const normInput = normalizeSearchPhrase(input);
  const inputTerms = normInput ? extractSearchTerms(normInput) : [];
  const seenNormalized = new Set<string>();
  const results: SearchSuggestionItem[] = [];
  const now = Date.now();
  const normalizedCountry =
    typeof userCountry === 'string' && /^[A-Z]{2}$/.test(userCountry.trim().toUpperCase())
      ? userCountry.trim().toUpperCase()
      : null;

  // 1. Personal recent searches first (capped when showing empty-state trending too)
  const recentLimit = normInput ? 4 : 5;
  for (const item of recentSearches) {
    const norm = normalizeSearchPhrase(item);
    if (!norm || seenNormalized.has(norm)) continue;
    if (normInput) {
      const terms = extractSearchTerms(norm);
      const matches =
        norm.includes(normInput) ||
        inputTerms.some((t) => terms.some((rt) => rt.startsWith(t) || rt === t));
      if (!matches) continue;
    }
    seenNormalized.add(norm);
    results.push({
      id: `recent:${norm}`,
      text: item,
      normalized: norm,
      source: 'recent',
    });
    if (results.length >= recentLimit) break;
  }

  // 2. Aggregated community searches matching same wording (threshold >= MIN_COMMUNITY_COUNT)
  const scoredCommunity: Array<{ entry: AggregatedSearchEntry; score: number }> = [];
  for (const entry of communitySearches) {
    if (entry.count < MIN_COMMUNITY_COUNT) continue;
    if (seenNormalized.has(entry.normalized)) continue;

    let matchScore = 0;
    if (!normInput) {
      matchScore = 10;
    } else {
      if (entry.normalized.startsWith(normInput)) {
        matchScore += 50;
      } else if (entry.normalized.includes(normInput)) {
        matchScore += 30;
      }

      let overlap = 0;
      for (const it of inputTerms) {
        if (entry.terms.some((et) => et === it)) {
          overlap += 1;
        } else if (entry.terms.some((et) => et.startsWith(it))) {
          overlap += 0.65;
        }
      }
      if (overlap > 0) {
        matchScore += Math.min(45, overlap * 18);
      }

      if (matchScore === 0) continue;
    }

    const popularity = Math.min(25, Math.log10(entry.count + 1) * 15);
    const ageDays = Math.max(0, (now - entry.lastSearchedAt) / 86_400_000);
    const freshness = 10 / (1 + ageDays / 14);
    const countryBoost =
      normalizedCountry && entry.country === normalizedCountry ? 10 : 0;

    scoredCommunity.push({
      entry,
      score: matchScore + popularity + freshness + countryBoost,
    });
  }

  scoredCommunity.sort((a, b) => {
    if (Math.abs(b.score - a.score) > 0.01) return b.score - a.score;
    return b.entry.count - a.entry.count;
  });

  for (const { entry } of scoredCommunity) {
    if (results.length >= maxItems) break;
    seenNormalized.add(entry.normalized);
    results.push({
      id: `community:${entry.id}`,
      text: entry.query,
      normalized: entry.normalized,
      source: 'community',
      count: entry.count,
    });
  }

  return results;
}
