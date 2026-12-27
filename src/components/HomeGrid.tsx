import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
} from 'firebase/firestore';
import { Film, HardDriveDownload, Heart, Play, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { OfflineSpiderGame } from './OfflineSpiderGame';
import { Post, User } from '../types';
import {
  db,
  handleFirestoreError,
  isMockOrTestPostId,
  isUnauthenticatedProfile,
  OperationType,
} from '../lib/firebase';
import { deduplicatePosts } from '../lib/postUtils';
import { getUserPrimaryLanguage, rankPosts, RankingMode } from '../lib/ranking';
import {
  formatFullExactDateTime,
  formatRealTimestamp,
  getTimestampEpoch,
} from '../lib/timeUtils';
import { useCountryCode } from '../lib/useCountryCode';
import { getWatchHistory, WatchHistoryEntry } from '../lib/watchHistory';

interface HomeGridProps {
  currentUser?: User | null;
  searchQuery: string;
  onClearSearch: () => void;
  onSelectPost: (post: Post) => void;
  onOpenLegal?: (page: 'about' | 'contact' | 'privacy' | 'terms') => void;
  onOpenDownloads?: () => void;
}

function formatCompactCount(count: number): string {
  if (count >= 1_000_000) {
    return `${(count / 1_000_000).toFixed(count >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  }
  if (count >= 1_000) {
    return `${(count / 1_000).toFixed(count >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  }
  return String(count);
}

function isLongformVideoPost(post: Post): boolean {
  if (post.isShort || post.type === 'short') return false;
  if (post.isLong || post.type === 'long') return true;
  if (post.type === 'video') return true;
  return Boolean(post.videoUrl && post.videoUrl.trim().length > 0);
}

function getInitials(name?: string): string {
  if (!name) return 'B';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

const FALLBACK_GRADIENTS = [
  'from-[#1c1f26] to-[#2e3440]',
  'from-[#23192d] to-[#3c243f]',
  'from-[#1a2626] to-[#243b3b]',
  'from-[#261c1d] to-[#402a2e]',
];

function getFallbackGradient(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) % FALLBACK_GRADIENTS.length;
  }
  return FALLBACK_GRADIENTS[Math.abs(hash)];
}

interface VideoCardProps {
  post: Post;
  isLcpCandidate?: boolean;
  isAboveFold?: boolean;
  onSelect: (post: Post) => void;
}

const VideoCard: React.FC<VideoCardProps> = ({
  post,
  isLcpCandidate = false,
  isAboveFold = false,
  onSelect,
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const thumbnailSrc = post.imageUrl || (post as unknown as { thumbnailUrl?: string }).thumbnailUrl || '';
  const showImage = Boolean(thumbnailSrc) && !thumbFailed;
  const showAvatar = Boolean(post.author?.avatar) && !avatarFailed;
  const hasViews = typeof post.viewsCount === 'number' && post.viewsCount > 0;
  const hasLikes = typeof post.score === 'number' && post.score > 0;
  const timestampSource = post.createdAt || post.timestamp;
  const relativeTime = formatRealTimestamp(timestampSource);
  const exactTime = formatFullExactDateTime(timestampSource);

  return (
    <article className="group flex flex-col min-w-0">
      <button
        type="button"
        onClick={() => onSelect(post)}
        className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] focus-visible:ring-offset-2 rounded-[10px]"
        aria-label={`Watch ${post.title}`}
      >
        {/* 16:9 Thumbnail Frame */}
        <div className="relative aspect-video w-full rounded-[10px] overflow-hidden bg-[#f2f2f2] ring-1 ring-inset ring-black/5">
          {showImage ? (
            <img
              src={thumbnailSrc}
              alt={post.title}
              width={640}
              height={360}
              loading={isAboveFold ? 'eager' : 'lazy'}
              decoding={isLcpCandidate ? 'sync' : 'async'}
              fetchPriority={isLcpCandidate ? 'high' : 'auto'}
              referrerPolicy="no-referrer"
              onError={() => setThumbFailed(true)}
              className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]"
            />
          ) : (
            <div
              className={`w-full h-full bg-gradient-to-br ${getFallbackGradient(post.id)} flex flex-col items-center justify-center px-4 text-center`}
            >
              <Film className="w-7 h-7 text-white/40 mb-2" />
              <span className="text-xs font-medium text-white/75 line-clamp-2 max-w-[200px]">
                {post.title}
              </span>
            </div>
          )}

          {/* Subtle hover scrim + play affordance */}
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-200 flex items-center justify-center">
            <span className="w-11 h-11 rounded-[10px] bg-black/75 text-white flex items-center justify-center opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200">
              <Play className="w-5 h-5 fill-[#ff235a] text-[#ff235a] translate-x-0.5" />
            </span>
          </div>

          {/* Duration overlay only when real duration exists */}
          {post.duration && post.duration.trim() && (
            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-[6px] bg-black/80 text-white text-[12px] font-medium leading-none tabular-nums">
              {post.duration}
            </span>
          )}
        </div>

        {/* Metadata */}
        <div className="mt-3 flex items-start gap-3">
          {/* Round Creator Avatar */}
          <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/8 flex items-center justify-center">
            {showAvatar ? (
              <img
                src={post.author.avatar}
                alt={post.author?.username || 'Creator'}
                width={36}
                height={36}
                loading={isAboveFold ? 'eager' : 'lazy'}
                decoding="async"
                fetchPriority="low"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="text-xs font-semibold text-[#0f0f0f]/80 select-none">
                {getInitials(post.author?.username)}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] leading-[1.35] font-semibold text-[#0f0f0f] line-clamp-2 tracking-[-0.01em] group-hover:text-black">
              {post.title}
            </h3>

            <p className="mt-1 text-[13px] leading-[1.3] text-[#606060] truncate">
              {post.author?.username || 'Unknown creator'}
            </p>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[13px] leading-[1.3] text-[#606060] tabular-nums">
              {hasViews && (
                <>
                  <span>
                    {formatCompactCount(post.viewsCount!)}{' '}
                    {post.viewsCount === 1 ? 'view' : 'views'}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {hasLikes && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="w-3.5 h-3.5 text-[#606060]" />
                    {formatCompactCount(post.score)}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <time dateTime={timestampSource} title={exactTime}>
                {relativeTime}
              </time>
            </div>
          </div>
        </div>
      </button>
    </article>
  );
};

const CardSkeleton: React.FC = () => (
  <div className="flex flex-col min-w-0" aria-hidden="true">
    <div className="aspect-video w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
    <div className="mt-3 flex items-start gap-3">
      <div className="w-9 h-9 rounded-full bg-[#f2f2f2] animate-pulse shrink-0" />
      <div className="flex-1 min-w-0 space-y-2 pt-0.5">
        <div className="h-4 w-11/12 rounded-[6px] bg-[#f2f2f2] animate-pulse" />
        <div className="h-4 w-3/5 rounded-[6px] bg-[#f2f2f2] animate-pulse" />
        <div className="h-3.5 w-2/5 rounded-[6px] bg-[#f2f2f2] animate-pulse" />
      </div>
    </div>
  </div>
);

const HOME_FEED_CACHE_KEY = 'buvaki_home_feed_v1';
const HOME_FEED_CACHE_LIMIT = 24;

function readCachedHomePosts(): Post[] {
  try {
    const raw = localStorage.getItem(HOME_FEED_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is Post =>
        Boolean(p && typeof p.id === 'string' && typeof p.title === 'string')
    );
  } catch {
    return [];
  }
}

function writeCachedHomePosts(posts: Post[]): void {
  try {
    const sorted = [...posts]
      .sort((a, b) => {
        const timeA = a.createdAtEpoch || getTimestampEpoch(a.createdAt || a.timestamp);
        const timeB = b.createdAtEpoch || getTimestampEpoch(b.createdAt || b.timestamp);
        return timeB - timeA;
      })
      .slice(0, HOME_FEED_CACHE_LIMIT)
      .map((p) => ({
        id: p.id,
        title: p.title,
        imageUrl: p.imageUrl,
        videoUrl: p.videoUrl,
        duration: p.duration,
        viewsCount: p.viewsCount,
        score: p.score,
        commentCount: p.commentCount,
        bookmarkCount: p.bookmarkCount,
        downloadCount: p.downloadCount,
        shareCount: p.shareCount,
        subBuvakiId: p.subBuvakiId,
        subBuvakiName: p.subBuvakiName,
        tags: Array.isArray(p.tags) ? p.tags.slice(0, 12) : [],
        country: p.country,
        language: p.language,
        category: p.category,
        createdAt: p.createdAt,
        createdAtEpoch: p.createdAtEpoch,
        timestamp: p.timestamp,
        type: p.type,
        isLong: p.isLong,
        isShort: p.isShort,
        authorId: p.authorId,
        author: p.author
          ? {
              id: p.author.id,
              username: p.author.username,
              handle: p.author.handle,
              avatar: p.author.avatar,
            }
          : undefined,
      }));
    localStorage.setItem(HOME_FEED_CACHE_KEY, JSON.stringify(sorted));
  } catch {
    // Ignore storage quota errors
  }
}

export const HomeGrid: React.FC<HomeGridProps> = ({
  currentUser = null,
  searchQuery,
  onClearSearch,
  onSelectPost,
  onOpenLegal,
  onOpenDownloads,
}) => {
  const isOnline = useOnlineStatus();
  const [posts, setPosts] = useState<Post[]>(() => readCachedHomePosts());
  const [isLoading, setIsLoading] = useState<boolean>(() => readCachedHomePosts().length === 0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const countryCode = useCountryCode();
  const userLanguage = useMemo(() => getUserPrimaryLanguage(), []);
  const [feedMode, setFeedMode] = useState<Exclude<RankingMode, 'related'>>('for-you');
  const [watchHistory, setWatchHistory] = useState<WatchHistoryEntry[]>(() =>
    getWatchHistory()
  );
  const [followingIds, setFollowingIds] = useState<string[]>(() =>
    Array.isArray(currentUser?.followingIds) ? currentUser!.followingIds : []
  );
  const [savedPostIds, setSavedPostIds] = useState<string[]>(() =>
    Array.isArray(currentUser?.savedPostIds) ? currentUser!.savedPostIds : []
  );

  // Keep watch history fresh when user returns to the home tab/page
  useEffect(() => {
    setWatchHistory(getWatchHistory());
    const handleFocus = () => setWatchHistory(getWatchHistory());
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, []);

  // Load latest follows/bookmarks once per signed-in user for accurate ranking
  useEffect(() => {
    let cancelled = false;
    if (!currentUser?.id) {
      setFollowingIds([]);
      setSavedPostIds([]);
      return;
    }
    getDoc(doc(db, 'users', currentUser.id))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as User;
        setFollowingIds(Array.isArray(data.followingIds) ? data.followingIds : []);
        setSavedPostIds(Array.isArray(data.savedPostIds) ? data.savedPostIds : []);
      })
      .catch((err) => {
        handleFirestoreError(err, OperationType.GET, `users/${currentUser.id}`);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Subscribe to bounded posts stream for real-time Home grid updates
  useEffect(() => {
    setPosts((prev) => {
      if (prev.length === 0) setIsLoading(true);
      return prev;
    });
    setLoadError(null);
    const postsQuery = query(collection(db, 'posts'), limit(60));
    const unsubscribe = onSnapshot(
      postsQuery,
      (snapshot) => {
        const raw: Post[] = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as Post))
          .filter((p) => {
            if (isMockOrTestPostId(p.id)) return false;
            if (isUnauthenticatedProfile(p.author)) return false;
            if (p.authorId && isUnauthenticatedProfile({ id: p.authorId })) return false;
            return isLongformVideoPost(p);
          });
        const deduped = deduplicatePosts(raw);
        if (deduped.length > 0 || navigator.onLine) {
          setPosts(deduped);
          writeCachedHomePosts(deduped);
        }
        setIsLoading(false);
        setLoadError(null);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'posts');
        setPosts((prev) => {
          if (prev.length === 0) {
            setLoadError('Could not load videos right now. Please try again.');
          }
          return prev;
        });
        setIsLoading(false);
      }
    );

    return unsubscribe;
  }, [retryToken]);

  const filteredPosts = useMemo(() => {
    const queryLower = searchQuery.trim().toLowerCase();

    const list = posts.filter((post) => {
      if (queryLower) {
        const haystack = [
          post.title,
          post.content,
          post.author?.username,
          post.author?.handle,
          post.subBuvakiName,
          ...(post.tags || []),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(queryLower)) return false;
      }

      return true;
    });

    return rankPosts(list, {
      mode: queryLower ? 'latest' : feedMode,
      userCountry: countryCode,
      userLanguage,
      followingIds,
      savedPostIds,
      watchHistory,
    });
  }, [posts, searchQuery, feedMode, countryCode, userLanguage, followingIds, savedPostIds, watchHistory]);

  const hasActiveFilter = searchQuery.trim().length > 0;
  const lcpThumbUrl =
    filteredPosts[0]?.imageUrl ||
    (filteredPosts[0] as unknown as { thumbnailUrl?: string } | undefined)?.thumbnailUrl ||
    '';

  useEffect(() => {
    if (!lcpThumbUrl || typeof document === 'undefined') return;
    const selector = 'link[data-buvaki-lcp-preload="true"]';
    let link = document.head.querySelector<HTMLLinkElement>(selector);
    if (!link) {
      link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'image';
      link.setAttribute('fetchpriority', 'high');
      link.setAttribute('data-buvaki-lcp-preload', 'true');
      document.head.appendChild(link);
    }
    if (link.href !== lcpThumbUrl) {
      link.href = lcpThumbUrl;
    }
  }, [lcpThumbUrl]);

  return (
    <section className="w-full pt-14 bg-white min-h-screen flex flex-col">
      {/* Main Longs Grid Container */}
      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-5 lg:px-6 pt-4 pb-8 flex-1 flex flex-col">
        {/* Feed Ranking Tabs (hidden while searching or offline) */}
        {isOnline && searchQuery.trim().length === 0 && (
          <div
            role="tablist"
            aria-label="Feed ranking"
            className="mb-5 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
          >
            {(
              [
                { id: 'for-you', label: 'For you' },
                { id: 'latest', label: 'Latest' },
                ...(countryCode ? [{ id: 'local' as const, label: 'Near You' }] : []),
              ] as Array<{ id: Exclude<RankingMode, 'related'>; label: string }>
            ).map((tab) => {
              const isActive = feedMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setFeedMode(tab.id)}
                  className={`h-8 px-3 rounded-[8px] text-[13px] font-medium whitespace-nowrap transition-colors shrink-0 ${
                    isActive
                      ? 'bg-[#0f0f0f] text-white'
                      : 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Search Feedback Line */}
        {isOnline && searchQuery.trim().length > 0 && !isLoading && !loadError && (
          <div className="mb-5 flex items-center justify-between gap-3 text-sm text-[#606060]">
            <p className="min-w-0 truncate tabular-nums">
              {filteredPosts.length === 0
                ? `No videos matching “${searchQuery.trim()}”`
                : `${filteredPosts.length} ${filteredPosts.length === 1 ? 'video' : 'videos'} for “${searchQuery.trim()}”`}
            </p>
            <button
              type="button"
              onClick={onClearSearch}
              className="px-3 py-1 rounded-[10px] text-[13px] font-medium text-[#0f0f0f] bg-[#f2f2f2] hover:bg-[#e5e5e5] transition-colors whitespace-nowrap shrink-0"
            >
              Clear search
            </button>
          </div>
        )}

        {/* Offline Screen with Falling Spider Artwork & 2D Runner Game */}
        {!isOnline && (
          <OfflineSpiderGame
            onOpenDownloads={onOpenDownloads}
            onRetry={() => setRetryToken((t) => t + 1)}
          />
        )}

        {/* Error State (Online errors only — offline handled by OfflineSpiderGame) */}
        {loadError && !isLoading && isOnline && (
          <div className="my-12 max-w-md mx-auto text-center">
            <p className="text-base font-semibold text-[#0f0f0f]">{loadError}</p>
            <p className="mt-1 text-xs text-[#606060]">
              Check your connection and try again.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {onOpenDownloads && (
                <button
                  type="button"
                  onClick={onOpenDownloads}
                  className="inline-flex items-center gap-2 h-9 px-4 rounded-[10px] bg-[#0f0f0f] text-white text-sm font-medium hover:bg-[#272727] transition-colors"
                >
                  <HardDriveDownload className="w-4 h-4" />
                  <span>Open Downloads</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setRetryToken((t) => t + 1)}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-[10px] bg-[#f2f2f2] text-[#0f0f0f] text-sm font-medium hover:bg-[#e5e5e5] transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Retry</span>
              </button>
            </div>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading && isOnline && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
            {Array.from({ length: 8 }).map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        )}

        {/* Empty State */}
        {isOnline && !isLoading && !loadError && filteredPosts.length === 0 && (
          <div className="my-16 max-w-sm mx-auto text-center">
            <div className="w-12 h-12 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-4">
              <Film className="w-6 h-6 text-[#ff235a]" />
            </div>
            <h2 className="text-base font-semibold text-[#0f0f0f]">
              {hasActiveFilter ? 'No matching videos' : 'No videos yet'}
            </h2>
            <p className="mt-1.5 text-sm text-[#606060]">
              {hasActiveFilter
                ? 'Try clearing your search to browse all longform videos.'
                : 'Longform videos published on Buvaki will appear here.'}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={onClearSearch}
                className="mt-5 h-9 px-4 rounded-[10px] bg-[#0f0f0f] text-white text-sm font-medium hover:bg-[#272727] transition-colors"
              >
                Clear search
              </button>
            )}
          </div>
        )}

        {/* Responsive Widescreen Video Grid */}
        {isOnline && !isLoading && !loadError && filteredPosts.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
            {filteredPosts.map((post, index) => (
              <VideoCard
                key={post.id}
                post={post}
                isLcpCandidate={index === 0}
                isAboveFold={index < 4}
                onSelect={onSelectPost}
              />
            ))}
          </div>
        )}

        {/* Minimal Footer */}
        {onOpenLegal && (
          <footer className="mt-auto pt-12">
            <div className="pt-6 border-t border-[#0f0f0f]/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#606060]">
              <nav aria-label="Footer" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <button
                  type="button"
                  onClick={() => onOpenLegal('about')}
                  className="hover:text-[#0f0f0f] transition-colors"
                >
                  About
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('contact')}
                  className="hover:text-[#0f0f0f] transition-colors"
                >
                  Contact
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="hover:text-[#0f0f0f] transition-colors"
                >
                  Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="hover:text-[#0f0f0f] transition-colors"
                >
                  Terms
                </button>
              </nav>
              <p className="text-[#888888]">© {new Date().getFullYear()} Buvaki</p>
            </div>
          </footer>
        )}
      </div>
    </section>
  );
};
