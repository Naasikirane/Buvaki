import React, { useEffect, useState } from 'react';
import {
  arrayRemove,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bookmark,
  ChevronLeft,
  Film,
  HardDriveDownload,
  Heart,
  History,
  Loader2,
  MoreVertical,
  Pencil,
  Play,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Post, User } from '../types';
import {
  db,
  dbCompleteWipeVideo,
  handleFirestoreError,
  isMockOrTestPostId,
  OperationType,
} from '../lib/firebase';
import { sendNotification } from '../lib/notifications';
import { deduplicatePosts } from '../lib/postUtils';
import {
  formatFullExactDateTime,
  formatRealTimestamp,
  getTimestampEpoch,
} from '../lib/timeUtils';
import {
  clearWatchHistory,
  getWatchHistory,
  historyEntryToPost,
  removeWatchHistoryItem,
  WatchHistoryEntry,
} from '../lib/watchHistory';

type ProfileTab = 'videos' | 'saved' | 'following';

interface ProfilePageProps {
  profileUserId?: string;
  currentUser: User | null;
  onBack: () => void;
  onEditProfile: () => void;
  onUploadVideo: () => void;
  onSelectPost: (post: Post) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenDownloads?: () => void;
  onSignIn?: () => Promise<void>;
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

const AUTH_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateAuthCode(length = 8): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < length; i++) {
    code += AUTH_CODE_CHARS[bytes[i] % AUTH_CODE_CHARS.length];
  }
  return code;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  profileUserId,
  currentUser,
  onBack,
  onEditProfile,
  onUploadVideo,
  onSelectPost,
  onOpenProfile,
  onOpenDownloads,
  onSignIn,
}) => {
  const targetUserId = profileUserId || currentUser?.id || '';
  const isOwnProfile = Boolean(currentUser && targetUserId === currentUser.id);

  const [fetchedProfile, setFetchedProfile] = useState<User | null>(null);
  const [ownUserDoc, setOwnUserDoc] = useState<User | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(
    !isOwnProfile && Boolean(targetUserId)
  );
  const [profileNotFound, setProfileNotFound] = useState(false);

  const [videos, setVideos] = useState<Post[]>([]);
  const [isLoadingVideos, setIsLoadingVideos] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [coverFailed, setCoverFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const [openMenuPostId, setOpenMenuPostId] = useState<string | null>(null);
  const [pendingDeletePost, setPendingDeletePost] = useState<Post | null>(null);
  const [deleteAuthCode, setDeleteAuthCode] = useState('');
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ProfileTab>('videos');
  const [showHistory, setShowHistory] = useState(false);
  const [historyItems, setHistoryItems] = useState<WatchHistoryEntry[]>([]);

  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const [savedVideos, setSavedVideos] = useState<Post[]>([]);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);

  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [followingUsers, setFollowingUsers] = useState<User[]>([]);
  const [isLoadingFollowing, setIsLoadingFollowing] = useState(false);
  const [isTogglingProfileFollow, setIsTogglingProfileFollow] = useState(false);

  const profile = isOwnProfile
    ? ownUserDoc
      ? { ...currentUser, ...ownUserDoc }
      : currentUser
    : fetchedProfile;
  const isFollowingTarget = Boolean(
    !isOwnProfile && currentUser && targetUserId && followingIds.includes(targetUserId)
  );

  const openDeleteModal = (post: Post) => {
    setOpenMenuPostId(null);
    setPendingDeletePost(post);
    setDeleteAuthCode(generateAuthCode(8));
    setDeleteConfirmInput('');
    setDeleteError(null);
  };

  const closeDeleteModal = () => {
    if (isDeleting) return;
    setPendingDeletePost(null);
    setDeleteConfirmInput('');
    setDeleteError(null);
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingDeletePost || !currentUser || isDeleting) return;
    if (deleteConfirmInput.trim() !== deleteAuthCode) {
      setDeleteError('Code does not match. Please enter the exact 8 characters shown above.');
      return;
    }

    setIsDeleting(true);
    setDeleteError(null);
    try {
      await dbCompleteWipeVideo(pendingDeletePost, currentUser.id);
      setVideos((prev) => prev.filter((v) => v.id !== pendingDeletePost.id));
      setPendingDeletePost(null);
      setDeleteConfirmInput('');
    } catch (err: any) {
      setDeleteError(err?.message || 'Could not delete video. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  useEffect(() => {
    if (!openMenuPostId) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuPostId(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [openMenuPostId]);

  useEffect(() => {
    if (!pendingDeletePost) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting) closeDeleteModal();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [pendingDeletePost, isDeleting]);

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

  useEffect(() => {
    if (!isOwnProfile) {
      setShowHistory(false);
      setActiveTab('videos');
    }
  }, [isOwnProfile, targetUserId]);

  useEffect(() => {
    if (showHistory && isOwnProfile) {
      setHistoryItems(getWatchHistory());
    }
  }, [showHistory, isOwnProfile]);

  // Fetch current user's fresh Firestore doc once (followersCount, savedPostIds, followingIds)
  useEffect(() => {
    let cancelled = false;
    if (!currentUser?.id) {
      setOwnUserDoc(null);
      setSavedPostIds([]);
      setFollowingIds([]);
      return;
    }
    getDoc(doc(db, 'users', currentUser.id))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const data = { id: snap.id, ...snap.data() } as User;
        setOwnUserDoc(data);
        setSavedPostIds(Array.isArray(data.savedPostIds) ? data.savedPostIds : []);
        setFollowingIds(Array.isArray(data.followingIds) ? data.followingIds : []);
      })
      .catch((err) => {
        handleFirestoreError(err, OperationType.GET, `users/${currentUser.id}`);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  // Load saved videos when Saved tab is opened
  useEffect(() => {
    if (!isOwnProfile || activeTab !== 'saved' || showHistory) return;
    let cancelled = false;
    const ids = savedPostIds.slice(0, 30);
    if (ids.length === 0) {
      setSavedVideos([]);
      setIsLoadingSaved(false);
      return;
    }
    setIsLoadingSaved(true);
    Promise.all(
      ids.map((id) =>
        getDoc(doc(db, 'posts', id))
          .then((snap) => (snap.exists() ? ({ id: snap.id, ...snap.data() } as Post) : null))
          .catch(() => null)
      )
    )
      .then((list) => {
        if (cancelled) return;
        setSavedVideos(list.filter((p): p is Post => Boolean(p)));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSaved(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOwnProfile, activeTab, showHistory, savedPostIds]);

  // Load followed creators when Following tab is opened
  useEffect(() => {
    if (!isOwnProfile || activeTab !== 'following' || showHistory) return;
    let cancelled = false;
    const ids = followingIds.slice(0, 30);
    if (ids.length === 0) {
      setFollowingUsers([]);
      setIsLoadingFollowing(false);
      return;
    }
    setIsLoadingFollowing(true);
    Promise.all(
      ids.map((id) =>
        getDoc(doc(db, 'users', id))
          .then((snap) => (snap.exists() ? ({ id: snap.id, ...snap.data() } as User) : null))
          .catch(() => null)
      )
    )
      .then((list) => {
        if (cancelled) return;
        setFollowingUsers(list.filter((u): u is User => Boolean(u)));
      })
      .finally(() => {
        if (!cancelled) setIsLoadingFollowing(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOwnProfile, activeTab, showHistory, followingIds]);

  const handleToggleHistory = () => {
    setShowHistory((prev) => {
      const next = !prev;
      if (next) setHistoryItems(getWatchHistory());
      return next;
    });
  };

  const handleRemoveHistoryItem = (postId: string) => {
    setHistoryItems(removeWatchHistoryItem(postId));
  };

  const handleClearHistory = () => {
    clearWatchHistory();
    setHistoryItems([]);
  };

  const handleUnsaveVideo = async (postId: string) => {
    if (!currentUser) return;
    setSavedPostIds((prev) => prev.filter((id) => id !== postId));
    setSavedVideos((prev) => prev.filter((p) => p.id !== postId));
    try {
      await setDoc(
        doc(db, 'users', currentUser.id),
        { savedPostIds: arrayRemove(postId) },
        { merge: true }
      );
      await updateDoc(doc(db, 'posts', postId), {
        bookmarkCount: increment(-1),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
    }
  };

  const handleUnfollowCreator = async (creatorId: string) => {
    if (!currentUser) return;
    setFollowingIds((prev) => prev.filter((id) => id !== creatorId));
    setFollowingUsers((prev) => prev.filter((u) => u.id !== creatorId));
    try {
      await setDoc(
        doc(db, 'users', currentUser.id),
        { followingIds: arrayRemove(creatorId) },
        { merge: true }
      );
      await setDoc(
        doc(db, 'users', creatorId),
        { followersCount: increment(-1) },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${creatorId}`);
    }
  };

  const handleToggleFollowProfile = async () => {
    if (!targetUserId || isOwnProfile) return;
    if (!currentUser) {
      await onSignIn?.();
      return;
    }
    if (isTogglingProfileFollow) return;
    const nextFollow = !isFollowingTarget;
    const delta = nextFollow ? 1 : -1;
    setFollowingIds((prev) =>
      nextFollow ? Array.from(new Set([...prev, targetUserId])) : prev.filter((id) => id !== targetUserId)
    );
    setFetchedProfile((prev) =>
      prev ? { ...prev, followersCount: Math.max(0, (prev.followersCount || 0) + delta) } : prev
    );
    setIsTogglingProfileFollow(true);
    try {
      await setDoc(
        doc(db, 'users', currentUser.id),
        { followingIds: nextFollow ? arrayUnion(targetUserId) : arrayRemove(targetUserId) },
        { merge: true }
      );
      await setDoc(
        doc(db, 'users', targetUserId),
        { followersCount: increment(delta) },
        { merge: true }
      );
      if (nextFollow) {
        sendNotification({
          recipientId: targetUserId,
          actor: currentUser,
          type: 'follow',
          title: `${currentUser.username} followed you`,
          message: 'Tap to view their profile.',
          targetUserId: currentUser.id,
        });
      }
    } catch (err) {
      setFollowingIds((prev) =>
        nextFollow ? prev.filter((id) => id !== targetUserId) : Array.from(new Set([...prev, targetUserId]))
      );
      setFetchedProfile((prev) =>
        prev ? { ...prev, followersCount: Math.max(0, (prev.followersCount || 0) - delta) } : prev
      );
      handleFirestoreError(err, OperationType.UPDATE, `users/${targetUserId}`);
    } finally {
      setIsTogglingProfileFollow(false);
    }
  };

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
          data-tooltip="Back to home"
          data-tooltip-placement="right"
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
              <p className="text-sm text-[#606060] truncate mt-0.5 tabular-nums">
                {displayHandle}
                {displayHandle && ' · '}
                {formatCompactCount(Math.max(0, profile.followersCount || 0))}{' '}
                {Math.max(0, profile.followersCount || 0) === 1 ? 'follower' : 'followers'}
              </p>
              {profile.bio && profile.bio.trim() && (
                <p className="mt-2 text-sm text-[#0f0f0f]/80 max-w-2xl leading-relaxed whitespace-pre-line break-words">
                  {profile.bio.trim()}
                </p>
              )}
            </div>
          </div>

          {isOwnProfile ? (
            <div className="flex items-center gap-2 self-start sm:self-end sm:mb-1 shrink-0">
              <button
                type="button"
                onClick={handleToggleHistory}
                aria-pressed={showHistory}
                className={`h-9 px-4 rounded-[10px] border text-sm font-medium inline-flex items-center gap-2 transition-colors shrink-0 ${
                  showHistory
                    ? 'border-[#0f0f0f] bg-[#0f0f0f] text-white hover:bg-[#272727]'
                    : 'border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f]'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>History</span>
              </button>
              {onOpenDownloads && (
                <button
                  type="button"
                  onClick={onOpenDownloads}
                  className="h-9 px-4 rounded-[10px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-sm font-medium inline-flex items-center gap-2 transition-colors shrink-0"
                >
                  <HardDriveDownload className="w-3.5 h-3.5" />
                  <span>Downloads</span>
                </button>
              )}
              <button
                type="button"
                onClick={onEditProfile}
                className="h-9 px-4 rounded-[10px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-sm font-medium inline-flex items-center gap-2 transition-colors shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Update profile</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleToggleFollowProfile}
              disabled={isTogglingProfileFollow}
              className={`self-start sm:self-end sm:mb-1 h-9 px-5 rounded-[10px] text-sm font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0 disabled:opacity-60 ${
                isFollowingTarget
                  ? 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
                  : 'bg-[#0f0f0f] hover:bg-[#272727] text-white'
              }`}
            >
              {isFollowingTarget ? (
                <span>Following</span>
              ) : (
                <>
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Follow</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Own-Profile Section Tabs: Videos, Saved, Following */}
        {isOwnProfile && !showHistory && (
          <div
            role="tablist"
            aria-label="Profile sections"
            className="pt-4 flex items-center gap-2 overflow-x-auto no-scrollbar"
          >
            {(
              [
                { id: 'videos', label: 'Videos', count: videos.length },
                { id: 'saved', label: 'Saved', count: savedPostIds.length },
                { id: 'following', label: 'Following', count: followingIds.length },
              ] as Array<{ id: ProfileTab; label: string; count: number }>
            ).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`h-8 px-3.5 rounded-[8px] text-[13px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                    isActive
                      ? 'bg-[#0f0f0f] text-white'
                      : 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span className={`text-[11px] tabular-nums ${isActive ? 'text-white/75' : 'text-[#606060]'}`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Uploaded Videos, Saved, Following, or Watch History */}
        {showHistory && isOwnProfile ? (
          <div className="pt-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <h2 className="text-sm font-semibold text-[#0f0f0f]">
                Watch history
              </h2>
              {historyItems.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="h-8 px-3 rounded-[8px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear history</span>
                </button>
              )}
            </div>

            {historyItems.length === 0 ? (
              <div className="py-14 text-center max-w-sm mx-auto">
                <div className="w-12 h-12 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-3.5">
                  <History className="w-6 h-6 text-[#ff235a]" />
                </div>
                <p className="text-sm font-semibold text-[#0f0f0f]">
                  No watch history yet
                </p>
                <p className="mt-1 text-xs text-[#606060]">
                  Videos you watch will appear here so you can jump back in anytime.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
                {historyItems.map((entry, index) => (
                  <HistoryVideoCard
                    key={entry.id}
                    entry={entry}
                    isAboveFold={index < 4}
                    onSelect={() => onSelectPost(historyEntryToPost(entry))}
                    onRemove={() => handleRemoveHistoryItem(entry.id)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : isOwnProfile && activeTab === 'saved' ? (
          <div className="pt-6">
            <h2 className="text-sm font-semibold text-[#0f0f0f] mb-4">Saved videos</h2>
            {isLoadingSaved ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="space-y-2.5" aria-hidden="true">
                    <div className="aspect-video w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
                    <div className="h-4 w-4/5 rounded bg-[#f2f2f2] animate-pulse" />
                    <div className="h-3.5 w-2/5 rounded bg-[#f2f2f2] animate-pulse" />
                  </div>
                ))}
              </div>
            ) : savedVideos.length === 0 ? (
              <div className="py-14 text-center max-w-sm mx-auto">
                <div className="w-12 h-12 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-3.5">
                  <Bookmark className="w-6 h-6 text-[#ff235a]" />
                </div>
                <p className="text-sm font-semibold text-[#0f0f0f]">No saved videos yet</p>
                <p className="mt-1 text-xs text-[#606060]">
                  Tap Save on any video to bookmark it here for later.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
                {savedVideos.map((video, index) => (
                  <SavedVideoCard
                    key={video.id}
                    post={video}
                    isAboveFold={index < 4}
                    onSelect={() => onSelectPost(video)}
                    onRemove={() => handleUnsaveVideo(video.id)}
                  />
                ))}
              </div>
            )}
          </div>
        ) : isOwnProfile && activeTab === 'following' ? (
          <div className="pt-6">
            <h2 className="text-sm font-semibold text-[#0f0f0f] mb-4">Following</h2>
            {isLoadingFollowing ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="h-20 rounded-[12px] bg-[#f2f2f2] animate-pulse" />
                ))}
              </div>
            ) : followingUsers.length === 0 ? (
              <div className="py-14 text-center max-w-sm mx-auto">
                <div className="w-12 h-12 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-3.5">
                  <Users className="w-6 h-6 text-[#ff235a]" />
                </div>
                <p className="text-sm font-semibold text-[#0f0f0f]">Not following anyone yet</p>
                <p className="mt-1 text-xs text-[#606060]">
                  Follow creators on their videos or profiles to see them here.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {followingUsers.map((creator) => (
                  <div
                    key={creator.id}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-[12px] border border-[#0f0f0f]/10 bg-white"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(creator.id)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left group"
                    >
                      {creator.avatar ? (
                        <img
                          src={creator.avatar}
                          alt={creator.username}
                          width={44}
                          height={44}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-full object-cover shrink-0 ring-1 ring-black/8"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-[#0f0f0f] text-white flex items-center justify-center text-sm font-semibold shrink-0">
                          {getInitials(creator.username)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0f0f0f] truncate group-hover:underline">
                          {creator.username}
                        </p>
                        <p className="text-xs text-[#606060] truncate tabular-nums">
                          {creator.handle}
                          {creator.followersCount
                            ? ` · ${formatCompactCount(creator.followersCount)} ${
                                creator.followersCount === 1 ? 'follower' : 'followers'
                              }`
                            : ''}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUnfollowCreator(creator.id)}
                      className="h-8 px-3 rounded-[8px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-xs font-medium shrink-0 transition-colors"
                    >
                      Unfollow
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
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
                {videos.map((video, index) => (
                  <ProfileVideoCard
                    key={video.id}
                    post={video}
                    isLcpCandidate={index === 0}
                    isAboveFold={index < 4}
                    canDelete={isOwnProfile}
                    isMenuOpen={openMenuPostId === video.id}
                    onToggleMenu={() =>
                      setOpenMenuPostId((curr) => (curr === video.id ? null : video.id))
                    }
                    onCloseMenu={() => setOpenMenuPostId(null)}
                    onRequestDelete={() => openDeleteModal(video)}
                    onSelect={onSelectPost}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Permanent Delete Confirmation Modal */}
      {pendingDeletePost && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center px-4 py-6"
          onClick={closeDeleteModal}
          role="dialog"
          aria-modal="true"
          aria-label="Delete video permanently"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[420px] bg-white rounded-2xl border border-[#0f0f0f]/10 shadow-xl p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#0f0f0f]">
                  Delete video permanently
                </h2>
                <p className="mt-1 text-xs text-[#606060] leading-relaxed">
                  This will completely wipe the video, its media file, likes, and comments. This cannot be undone.
                </p>
              </div>
              <button
                type="button"
                onClick={closeDeleteModal}
                disabled={isDeleting}
                aria-label="Close"
                className="w-7 h-7 rounded-lg hover:bg-[#f2f2f2] flex items-center justify-center text-[#606060] shrink-0 disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 p-2.5 rounded-[10px] bg-[#f8f8f8] border border-[#0f0f0f]/8 flex items-center gap-3">
              {pendingDeletePost.imageUrl ? (
                <img
                  src={pendingDeletePost.imageUrl}
                  alt={pendingDeletePost.title}
                  width={64}
                  height={36}
                  decoding="async"
                  className="w-16 h-9 rounded-[6px] object-cover shrink-0 bg-[#e5e5e5]"
                />
              ) : (
                <div className="w-16 h-9 rounded-[6px] bg-[#1c1f26] flex items-center justify-center shrink-0">
                  <Film className="w-4 h-4 text-white/40" />
                </div>
              )}
              <p className="text-xs font-medium text-[#0f0f0f] line-clamp-2 min-w-0">
                {pendingDeletePost.title}
              </p>
            </div>

            <form onSubmit={handleConfirmDelete} className="mt-5 space-y-3">
              <div className="text-center rounded-[10px] bg-[#f2f2f2] py-3 px-4 border border-[#0f0f0f]/10">
                <p className="text-[11px] text-[#606060] mb-1">
                  Type these 8 characters to authorize deletion
                </p>
                <span className="font-mono text-lg font-bold tracking-[0.25em] text-[#0f0f0f] select-all">
                  {deleteAuthCode}
                </span>
              </div>

              <input
                type="text"
                value={deleteConfirmInput}
                onChange={(e) => {
                  setDeleteConfirmInput(e.target.value.slice(0, 8));
                  if (deleteError) setDeleteError(null);
                }}
                placeholder="Enter 8-character code"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                className="w-full px-3.5 py-2.5 rounded-[10px] border border-[#0f0f0f]/20 text-sm font-mono tracking-[0.18em] text-center text-[#0f0f0f] placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-[#0f0f0f]"
              />

              {deleteError && (
                <p className="text-xs text-[#cc0000]">{deleteError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={isDeleting}
                  className="h-9 px-4 rounded-[10px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-sm font-medium transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isDeleting || deleteConfirmInput.trim() !== deleteAuthCode
                  }
                  className="h-9 px-4 rounded-[10px] bg-[#cc0000] hover:bg-[#a80000] disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                >
                  {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isDeleting ? 'Deleting...' : 'Delete permanently'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
};

interface ProfileVideoCardProps {
  post: Post;
  isLcpCandidate?: boolean;
  isAboveFold?: boolean;
  canDelete: boolean;
  isMenuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onRequestDelete: () => void;
  onSelect: (post: Post) => void;
}

const ProfileVideoCard: React.FC<ProfileVideoCardProps> = ({
  post,
  isLcpCandidate = false,
  isAboveFold = false,
  canDelete,
  isMenuOpen,
  onToggleMenu,
  onCloseMenu,
  onRequestDelete,
  onSelect,
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const thumbnailSrc =
    post.imageUrl || (post as unknown as { thumbnailUrl?: string }).thumbnailUrl || '';
  const hasViews = typeof post.viewsCount === 'number' && post.viewsCount > 0;
  const hasLikes = typeof post.score === 'number' && post.score > 0;
  const timestampSource = post.createdAt || post.timestamp;

  return (
    <article className="group flex flex-col min-w-0 relative">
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
      </button>

      <div className="mt-2.5 flex items-start justify-between gap-2 min-w-0">
        <button
          type="button"
          onClick={() => onSelect(post)}
          className="flex-1 min-w-0 text-left focus:outline-none"
        >
          <h3 className="text-[14px] leading-[1.35] font-semibold text-[#0f0f0f] line-clamp-2 tracking-[-0.01em] group-hover:text-black">
            {post.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-[1.3] text-[#606060] tabular-nums">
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
        </button>

        {canDelete && (
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleMenu();
              }}
              aria-label="Video options"
              aria-expanded={isMenuOpen}
              className="w-7 h-7 -mr-1 rounded-full flex items-center justify-center text-[#606060] hover:text-[#0f0f0f] hover:bg-[#f2f2f2] transition-colors focus:outline-none"
            >
              <MoreVertical className="w-4 h-4" />
            </button>

            {isMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={onCloseMenu}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  className="absolute right-0 mt-1 w-40 rounded-xl bg-white border border-[#0f0f0f]/10 shadow-lg py-1 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={onRequestDelete}
                    className="w-full px-3 py-2 text-left text-xs font-medium text-[#cc0000] hover:bg-red-50 flex items-center gap-2 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete video</span>
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </article>
  );
};

interface HistoryVideoCardProps {
  entry: WatchHistoryEntry;
  isAboveFold?: boolean;
  onSelect: () => void;
  onRemove: () => void;
}

const HistoryVideoCard: React.FC<HistoryVideoCardProps> = ({
  entry,
  isAboveFold = false,
  onSelect,
  onRemove,
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const watchedIso = new Date(entry.watchedAt).toISOString();

  return (
    <article className="group flex flex-col min-w-0 relative">
      <button
        type="button"
        onClick={onSelect}
        className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] focus-visible:ring-offset-2 rounded-[10px]"
        aria-label={`Watch ${entry.title}`}
      >
        <div className="relative aspect-video w-full rounded-[10px] overflow-hidden bg-[#f2f2f2] ring-1 ring-inset ring-black/5">
          {entry.imageUrl && !thumbFailed ? (
            <img
              src={entry.imageUrl}
              alt={entry.title}
              width={640}
              height={360}
              loading={isAboveFold ? 'eager' : 'lazy'}
              decoding="async"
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

          {entry.duration && entry.duration.trim() && (
            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-[6px] bg-black/80 text-white text-[12px] font-medium leading-none tabular-nums">
              {entry.duration}
            </span>
          )}
        </div>
      </button>

      <div className="mt-2.5 flex items-start justify-between gap-2 min-w-0">
        <button
          type="button"
          onClick={onSelect}
          className="flex-1 min-w-0 text-left focus:outline-none"
        >
          <h3 className="text-[14px] leading-[1.35] font-semibold text-[#0f0f0f] line-clamp-2 tracking-[-0.01em] group-hover:text-black">
            {entry.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-[1.3] text-[#606060] tabular-nums">
            {entry.author?.username && (
              <>
                <span className="truncate max-w-[140px]">{entry.author.username}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <time
              dateTime={watchedIso}
              title={formatFullExactDateTime(watchedIso)}
            >
              Watched {formatRealTimestamp(watchedIso)}
            </time>
          </div>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remove ${entry.title} from watch history`}
          data-tooltip="Remove from history"
          data-tooltip-placement="top"
          className="w-7 h-7 -mr-1 rounded-full flex items-center justify-center text-[#606060] hover:text-[#0f0f0f] hover:bg-[#f2f2f2] transition-colors shrink-0 focus:outline-none"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </article>
  );
};

interface SavedVideoCardProps {
  post: Post;
  isAboveFold?: boolean;
  onSelect: () => void;
  onRemove: () => void;
}

const SavedVideoCard: React.FC<SavedVideoCardProps> = ({
  post,
  isAboveFold = false,
  onSelect,
  onRemove,
}) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const thumbnailSrc = post.imageUrl || '';

  return (
    <article className="group flex flex-col min-w-0 relative">
      <button
        type="button"
        onClick={onSelect}
        className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] focus-visible:ring-offset-2 rounded-[10px]"
        aria-label={`Watch ${post.title}`}
      >
        <div className="relative aspect-video w-full rounded-[10px] overflow-hidden bg-[#f2f2f2] ring-1 ring-inset ring-black/5">
          {thumbnailSrc && !thumbFailed ? (
            <img
              src={thumbnailSrc}
              alt={post.title}
              width={640}
              height={360}
              loading={isAboveFold ? 'eager' : 'lazy'}
              decoding="async"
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
      </button>

      <div className="mt-2.5 flex items-start justify-between gap-2 min-w-0">
        <button
          type="button"
          onClick={onSelect}
          className="flex-1 min-w-0 text-left focus:outline-none"
        >
          <h3 className="text-[14px] leading-[1.35] font-semibold text-[#0f0f0f] line-clamp-2 tracking-[-0.01em] group-hover:text-black">
            {post.title}
          </h3>
          <p className="mt-1 text-[12px] text-[#606060] truncate">
            {post.author?.username || 'Creator'}
          </p>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          aria-label={`Remove ${post.title} from saved`}
          data-tooltip="Remove bookmark"
          data-tooltip-placement="top"
          className="w-7 h-7 -mr-1 rounded-full flex items-center justify-center text-[#606060] hover:text-[#0f0f0f] hover:bg-[#f2f2f2] transition-colors shrink-0 focus:outline-none"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </article>
  );
};
