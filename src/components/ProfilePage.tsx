import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { ChevronLeft, Film, Heart, Pencil, Play, Plus } from 'lucide-react';
import { Post, User } from '../types';
import {
  db,
  handleFirestoreError,
  isMockOrTestPostId,
  OperationType,
} from '../lib/firebase';
import { deduplicatePosts } from '../lib/postUtils';
import {
  formatFullExactDateTime,
  formatRealTimestamp,
  getTimestampEpoch,
} from '../lib/timeUtils';

interface ProfilePageProps {
  profileUserId?: string;
  currentUser: User | null;
  onBack: () => void;
  onEditProfile: () => void;
  onUploadVideo: () => void;
  onSelectPost: (post: Post) => void;
}

function formatCompactCount(count: number): string {
  const safe = Math.max(0, count);
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(safe >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(safe >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K`;
  }
  return String(safe);
}

function getInitials(name?: string): string {
  if (!name) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function isVideoPost(post: Post): boolean {
  if (post.isShort || post.type === 'short') return false;
  if (post.isLong || post.type === 'long' || post.type === 'video') return true;
  return Boolean(post.videoUrl && post.videoUrl.trim().length > 0);
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  profileUserId,
  currentUser,
  onBack,
  onEditProfile,
  onUploadVideo,
  onSelectPost,
}) => {
  const targetUserId = profileUserId || currentUser?.id || '';
  const isOwnProfile = Boolean(currentUser && targetUserId === currentUser.id);

  const [fetchedProfile, setFetchedProfile] = useState<User | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(
    !isOwnProfile && Boolean(targetUserId)
  );
  const [profileNotFound, setProfileNotFound] = useState(false);

  const [videos, setVideos] = useState<Post[]>([]);
  const [isLoadingVideos, setIsLoadingVideos] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [coverFailed, setCoverFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const profile = isOwnProfile ? currentUser : fetchedProfile;

  useEffect(() => {
    setCoverFailed(false);
  }, [profile?.coverPhoto]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [profile?.avatar]);

  useEffect(() => {
    if (profile?.username) {
      document.title = `${profile.username} — Buvaki`;
    } else {
      document.title = 'Profile — Buvaki';
    }
  }, [profile?.username]);

  // Load target user profile when viewing someone else
  useEffect(() => {
    let cancelled = false;

    if (!targetUserId) {
      setFetchedProfile(null);
      setIsLoadingProfile(false);
      setProfileNotFound(true);
      return;
    }

    if (isOwnProfile) {
      setIsLoadingProfile(false);
      setProfileNotFound(false);
      return;
    }

    async function loadProfile() {
      setIsLoadingProfile(true);
      setProfileNotFound(false);
      try {
        const snap = await getDoc(doc(db, 'users', targetUserId));
        if (cancelled) return;
        if (snap.exists()) {
          setFetchedProfile({ id: snap.id, ...snap.data() } as User);
        } else {
          setFetchedProfile(null);
          setProfileNotFound(true);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${targetUserId}`);
        if (!cancelled) setProfileNotFound(true);
      } finally {
        if (!cancelled) setIsLoadingProfile(false);
      }
    }

    loadProfile();
    return () => {
      cancelled = true;
    };
  }, [targetUserId, isOwnProfile]);

  // Load uploaded videos for this profile
  useEffect(() => {
    let cancelled = false;

    if (!targetUserId) {
      setVideos([]);
      setIsLoadingVideos(false);
      return;
    }

    async function loadVideos() {
      setIsLoadingVideos(true);
      setLoadError(null);
      try {
        const q = query(
          collection(db, 'posts'),
          where('authorId', '==', targetUserId),
          limit(60)
        );
        const snap = await getDocs(q);
        if (cancelled) return;

        const list: Post[] = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Post))
          .filter((p) => !isMockOrTestPostId(p.id) && isVideoPost(p));

        const sorted = deduplicatePosts(list).sort((a, b) => {
          const tA = a.createdAtEpoch || getTimestampEpoch(a.createdAt || a.timestamp);
          const tB = b.createdAtEpoch || getTimestampEpoch(b.createdAt || b.timestamp);
          return tB - tA;
        });

        setVideos(sorted);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `posts?authorId=${targetUserId}`);
        if (!cancelled) setLoadError('Could not load videos.');
      } finally {
        if (!cancelled) setIsLoadingVideos(false);
      }
    }

    loadVideos();
    return () => {
      cancelled = true;
    };
  }, [targetUserId]);

  if (isLoadingProfile) {
    return (
      <section className="w-full min-h-screen bg-white">
        <div className="w-full h-44 sm:h-56 md:h-64 bg-[#f2f2f2] animate-pulse" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-12">
          <div className="-mt-12 sm:-mt-14 flex items-end gap-4">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-white bg-[#e5e5e5] animate-pulse shrink-0" />
            <div className="pb-2 space-y-2 flex-1">
              <div className="h-6 w-44 rounded bg-[#f2f2f2] animate-pulse" />
              <div className="h-4 w-28 rounded bg-[#f2f2f2] animate-pulse" />
            </div>
          </div>
        </div>
      </section>
    );
  }

  if (profileNotFound || !profile) {
    return (
      <section className="w-full min-h-screen bg-white flex items-center justify-center px-4">
        <div className="max-w-sm text-center">
          <h1 className="text-base font-semibold text-[#0f0f0f]">Profile not found</h1>
          <p className="mt-1.5 text-sm text-[#606060]">
            This profile may not exist or you may need to sign in.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-5 inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Back to home</span>
          </button>
        </div>
      </section>
    );
  }

  const displayName = profile.username || 'User';
  const displayHandle = profile.handle
    ? profile.handle.startsWith('@')
      ? profile.handle
      : `@${profile.handle}`
    : '';
  const hasCover = Boolean(profile.coverPhoto) && !coverFailed;
  const hasAvatar = Boolean(profile.avatar) && !avatarFailed;

  return (
    <section className="w-full min-h-screen bg-white">
      {/* Cover Photo Banner */}
      <div className="relative w-full h-44 sm:h-56 md:h-64 bg-[#f2f2f2] overflow-hidden">
        {hasCover && (
          <img
            src={profile.coverPhoto}
            alt={`${displayName} cover`}
            referrerPolicy="no-referrer"
            onError={() => setCoverFailed(true)}
            className="w-full h-full object-cover"
          />
        )}

        <button
          type="button"
          onClick={onBack}
          aria-label="Back to home"
          title="Back to home"
          className="absolute top-3 left-3 z-20 w-9 h-9 rounded-[10px] bg-black/55 hover:bg-black/80 text-white flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
      </div>

      {/* Profile Header */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pb-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#0f0f0f]/10">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3.5 sm:gap-5 min-w-0">
            <div className="-mt-12 sm:-mt-14 relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full border-4 border-white bg-[#0f0f0f] overflow-hidden shrink-0 ring-1 ring-black/8 flex items-center justify-center">
              {hasAvatar ? (
                <img
                  src={profile.avatar}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-3xl font-semibold text-white select-none">
                  {getInitials(displayName)}
                </span>
              )}
            </div>

            <div className="min-w-0 sm:pb-1">
              <h1 className="text-xl sm:text-2xl font-bold text-[#0f0f0f] tracking-tight truncate">
                {displayName}
              </h1>
              {displayHandle && (
                <p className="text-sm text-[#606060] truncate mt-0.5">
                  {displayHandle}
                </p>
              )}
            </div>
          </div>

          {isOwnProfile && (
            <button
              type="button"
              onClick={onEditProfile}
              className="self-start sm:self-end sm:mb-1 h-9 px-4 rounded-[10px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-sm font-medium inline-flex items-center gap-2 transition-colors shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Update profile</span>
            </button>
          )}
        </div>

        {/* Uploaded Videos */}
        <div className="pt-6">
          <h2 className="text-sm font-semibold text-[#0f0f0f] mb-4">
            Videos
          </h2>

          {loadError ? (
            <p className="text-sm text-[#606060] py-8">{loadError}</p>
          ) : isLoadingVideos ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-2.5" aria-hidden="true">
                  <div className="aspect-video w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
                  <div className="h-4 w-4/5 rounded bg-[#f2f2f2] animate-pulse" />
                  <div className="h-3.5 w-2/5 rounded bg-[#f2f2f2] animate-pulse" />
                </div>
              ))}
            </div>
          ) : videos.length === 0 ? (
            <div className="py-14 text-center max-w-sm mx-auto">
              <div className="w-12 h-12 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-3.5">
                <Film className="w-6 h-6 text-[#ff235a]" />
              </div>
              <p className="text-sm font-semibold text-[#0f0f0f]">
                No videos uploaded yet
              </p>
              {isOwnProfile && (
                <button
                  type="button"
                  onClick={onUploadVideo}
                  className="mt-4 inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>Upload video</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
              {videos.map((video) => (
                <ProfileVideoCard
                  key={video.id}
                  post={video}
                  onSelect={onSelectPost}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

interface ProfileVideoCardProps {
  post: Post;
  onSelect: (post: Post) => void;
}

const ProfileVideoCard: React.FC<ProfileVideoCardProps> = ({ post, onSelect }) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const thumbnailSrc =
    post.imageUrl || (post as unknown as { thumbnailUrl?: string }).thumbnailUrl || '';
  const hasViews = typeof post.viewsCount === 'number' && post.viewsCount > 0;
  const hasLikes = typeof post.score === 'number' && post.score > 0;
  const timestampSource = post.createdAt || post.timestamp;

  return (
    <article className="group flex flex-col min-w-0">
      <button
        type="button"
        onClick={() => onSelect(post)}
        className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] focus-visible:ring-offset-2 rounded-[10px]"
        aria-label={`Watch ${post.title}`}
      >
        <div className="relative aspect-video w-full rounded-[10px] overflow-hidden bg-[#f2f2f2] ring-1 ring-inset ring-black/5">
          {thumbnailSrc && !thumbFailed ? (
            <img
              src={thumbnailSrc}
              alt={post.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setThumbFailed(true)}
              className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.025]"
            />
          ) : (
            <div className="w-full h-full bg-[#1c1f26] flex items-center justify-center">
              <Film className="w-7 h-7 text-white/40" />
            </div>
          )}

          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors duration-200 flex items-center justify-center">
            <span className="w-10 h-10 rounded-[10px] bg-black/75 text-white flex items-center justify-center opacity-0 scale-95 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200">
              <Play className="w-4 h-4 fill-[#ff235a] text-[#ff235a] translate-x-0.5" />
            </span>
          </div>

          {post.duration && post.duration.trim() && (
            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-[6px] bg-black/80 text-white text-[12px] font-medium leading-none tabular-nums">
              {post.duration}
            </span>
          )}
        </div>

        <div className="mt-2.5 min-w-0">
          <h3 className="text-[14px] leading-[1.35] font-semibold text-[#0f0f0f] line-clamp-2 tracking-[-0.01em] group-hover:text-black">
            {post.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-[1.3] text-[#606060] tabular-nums">
            {hasViews && (
              <>
                <span>{formatCompactCount(post.viewsCount!)} views</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            {hasLikes && (
              <>
                <span className="inline-flex items-center gap-1">
                  <Heart className="w-3 h-3 text-[#606060]" />
                  {formatCompactCount(post.score)}
                </span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <time
              dateTime={timestampSource}
              title={formatFullExactDateTime(timestampSource)}
            >
              {formatRealTimestamp(timestampSource)}
            </time>
          </div>
        </div>
      </button>
    </article>
  );
};
