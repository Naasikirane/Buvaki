import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
} from 'firebase/firestore';
import { Film, Heart, MessageSquare, Play, RefreshCw, X } from 'lucide-react';
import { Post } from '../types';
import {
  db,
  handleFirestoreError,
  isMockOrTestPostId,
  isUnauthenticatedProfile,
  OperationType,
} from '../lib/firebase';
import { deduplicatePosts } from '../lib/postUtils';
import {
  formatFullExactDateTime,
  formatRealTimestamp,
  getTimestampEpoch,
} from '../lib/timeUtils';

interface HomeGridProps {
  searchQuery: string;
  onClearSearch: () => void;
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

function isPlayableRemoteOrLocalUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('local-media:') || trimmed.startsWith('blob:')) return false;
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/')
  );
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
  onSelect: (post: Post) => void;
}

const VideoCard: React.FC<VideoCardProps> = ({ post, onSelect }) => {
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
        aria-label={`Preview ${post.title}`}
      >
        {/* 16:9 Thumbnail Frame */}
        <div className="relative aspect-video w-full rounded-[10px] overflow-hidden bg-[#f2f2f2] ring-1 ring-inset ring-black/5">
          {showImage ? (
            <img
              src={thumbnailSrc}
              alt={post.title}
              loading="lazy"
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
                loading="lazy"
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
                  <span>{formatCompactCount(post.viewsCount!)} views</span>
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

interface PreviewModalProps {
  post: Post;
  onClose: () => void;
}

const VideoPreviewModal: React.FC<PreviewModalProps> = ({ post, onClose }) => {
  const [videoError, setVideoError] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const canAttemptVideo = isPlayableRemoteOrLocalUrl(post.videoUrl) && !videoError;
  const thumbnailSrc = post.imageUrl || '';
  const timestampSource = post.createdAt || post.timestamp;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-[2px] p-4 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={post.title}
    >
      <div
        className="w-full max-w-4xl bg-white rounded-[12px] overflow-hidden shadow-2xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Video / Poster Surface */}
        <div className="relative aspect-video w-full bg-[#0f0f0f] shrink-0">
          {canAttemptVideo ? (
            <video
              src={post.videoUrl}
              poster={thumbnailSrc || undefined}
              controls
              autoPlay
              playsInline
              onError={() => setVideoError(true)}
              className="w-full h-full object-contain bg-black"
            />
          ) : (
            <div className="relative w-full h-full flex items-center justify-center bg-[#111111]">
              {thumbnailSrc && !thumbFailed ? (
                <img
                  src={thumbnailSrc}
                  alt={post.title}
                  referrerPolicy="no-referrer"
                  onError={() => setThumbFailed(true)}
                  className="w-full h-full object-contain"
                />
              ) : (
                <Film className="w-12 h-12 text-white/30" />
              )}
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-5 py-4 flex items-end justify-between gap-3">
                <p className="text-xs sm:text-sm text-white/90">
                  Video stream isn&apos;t available to play yet. Showing thumbnail preview.
                </p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="absolute top-3 right-3 w-9 h-9 rounded-[10px] bg-black/65 hover:bg-black/85 text-white flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Details */}
        <div className="p-5 sm:p-6 overflow-y-auto">
          <h2 className="text-lg sm:text-xl font-semibold text-[#0f0f0f] leading-snug tracking-[-0.015em]">
            {post.title}
          </h2>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#0f0f0f]/10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/8 flex items-center justify-center">
                {post.author?.avatar && !avatarFailed ? (
                  <img
                    src={post.author.avatar}
                    alt={post.author.username}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-xs font-semibold text-[#0f0f0f]/80">
                    {getInitials(post.author?.username)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#0f0f0f] truncate">
                  {post.author?.username || 'Unknown creator'}
                </p>
                {post.author?.handle && (
                  <p className="text-xs text-[#606060] truncate">{post.author.handle}</p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 text-[13px] text-[#606060] tabular-nums">
              {typeof post.viewsCount === 'number' && post.viewsCount > 0 && (
                <>
                  <span>{formatCompactCount(post.viewsCount)} views</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {typeof post.score === 'number' && post.score > 0 && (
                <>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="w-4 h-4 text-[#ff235a]" />
                    {formatCompactCount(post.score)}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="inline-flex items-center gap-1">
                <MessageSquare className="w-4 h-4" />
                {formatCompactCount(post.commentCount || 0)}
              </span>
              <span aria-hidden="true">·</span>
              <time
                dateTime={timestampSource}
                title={formatFullExactDateTime(timestampSource)}
              >
                {formatRealTimestamp(timestampSource)}
              </time>
            </div>
          </div>

          {post.content && (
            <p className="mt-4 text-sm leading-relaxed text-[#0f0f0f]/85 whitespace-pre-line">
              {post.content}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export const HomeGrid: React.FC<HomeGridProps> = ({
  searchQuery,
  onClearSearch,
}) => {
  const [posts, setPosts] = useState<Post[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activePost, setActivePost] = useState<Post | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Subscribe to bounded posts stream for real-time Home grid updates
  useEffect(() => {
    setIsLoading(true);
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
        setPosts(deduplicatePosts(raw));
        setIsLoading(false);
        setLoadError(null);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'posts');
        setLoadError('Could not load videos right now. Please try again.');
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

    return [...list].sort((a, b) => {
      const timeA = a.createdAtEpoch || getTimestampEpoch(a.createdAt || a.timestamp);
      const timeB = b.createdAtEpoch || getTimestampEpoch(b.createdAt || b.timestamp);
      return timeB - timeA;
    });
  }, [posts, searchQuery]);

  const hasActiveFilter = searchQuery.trim().length > 0;

  return (
    <section className="w-full pt-14 bg-white min-h-screen">
      {/* Main Longs Grid Container */}
      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-5 lg:px-6 pt-5 pb-12">
        {/* Search Feedback Line */}
        {searchQuery.trim().length > 0 && !isLoading && !loadError && (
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

        {/* Error State */}
        {loadError && !isLoading && (
          <div className="my-12 max-w-md mx-auto text-center">
            <p className="text-base font-semibold text-[#0f0f0f]">{loadError}</p>
            <button
              type="button"
              onClick={() => setRetryToken((t) => t + 1)}
              className="mt-4 inline-flex items-center gap-2 h-9 px-4 rounded-[10px] bg-[#0f0f0f] text-white text-sm font-medium hover:bg-[#272727] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
            {Array.from({ length: 8 }).map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        )}

        {/* Empty State */}
        {!isLoading && !loadError && filteredPosts.length === 0 && (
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
        {!isLoading && !loadError && filteredPosts.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
            {filteredPosts.map((post) => (
              <VideoCard
                key={post.id}
                post={post}
                onSelect={(selected) => setActivePost(selected)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Lightweight Video Preview Modal */}
      {activePost && (
        <VideoPreviewModal post={activePost} onClose={() => setActivePost(null)} />
      )}
    </section>
  );
};
