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
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Bookmark,
  Check,
  Download,
  Film,
  Heart,
  Loader2,
  LogIn,
  Plus,
  Send,
  Share2,
  MessageCircle,
} from 'lucide-react';
import { Comment, Post, User } from '../types';
import {
  db,
  dbAddComment,
  dbVote,
  handleFirestoreError,
  isMockOrTestPostId,
  OperationType,
} from '../lib/firebase';
import { deduplicatePosts } from '../lib/postUtils';
import {
  formatFullExactDateTime,
  formatRealTimestamp,
  getTimestampEpoch,
  parseTimestampToDate,
} from '../lib/timeUtils';

export type WatchRightTab = 'related' | 'comments';

interface WatchPageProps {
  postId: string;
  initialPost?: Post | null;
  currentUser: User | null;
  activeTab: WatchRightTab;
  onChangeTab: (tab: WatchRightTab) => void;
  onBack: () => void;
  onSelectPost: (post: Post) => void;
  onSignIn: () => Promise<void>;
  isSigningIn?: boolean;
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

function isPlayableUrl(url?: string): boolean {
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

function formatPublishDateTime(value: unknown): string {
  const date = parseTimestampToDate(value);
  try {
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return date.toLocaleString();
  }
}

export const WatchPage: React.FC<WatchPageProps> = ({
  postId,
  initialPost = null,
  currentUser,
  activeTab,
  onChangeTab,
  onBack,
  onSelectPost,
  onSignIn,
  isSigningIn = false,
}) => {
  const [post, setPost] = useState<Post | null>(
    initialPost && initialPost.id === postId ? initialPost : null
  );
  const [isLoadingPost, setIsLoadingPost] = useState<boolean>(
    !(initialPost && initialPost.id === postId)
  );
  const [postNotFound, setPostNotFound] = useState(false);

  const [videoError, setVideoError] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [publisherAvatarFailed, setPublisherAvatarFailed] = useState(false);

  const [publisherProfile, setPublisherProfile] = useState<User | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [isTogglingFollow, setIsTogglingFollow] = useState(false);

  const [isLoved, setIsLoved] = useState(false);
  const [isTogglingLove, setIsTogglingLove] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isTogglingBookmark, setIsTogglingBookmark] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [isDescExpanded, setIsDescExpanded] = useState(false);

  const [comments, setComments] = useState<Comment[]>([]);
  const [isLoadingComments, setIsLoadingComments] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  const [creatorVideos, setCreatorVideos] = useState<Post[]>([]);
  const [isLoadingCreatorVideos, setIsLoadingCreatorVideos] = useState(false);

  useEffect(() => {
    setVideoError(false);
    setThumbFailed(false);
    setPublisherAvatarFailed(false);
    setCopiedShare(false);
    setIsDescExpanded(false);
    setCommentError(null);
  }, [postId]);

  // Live subscription to the post document
  useEffect(() => {
    if (!postId) {
      setPostNotFound(true);
      setIsLoadingPost(false);
      return;
    }

    const postRef = doc(db, 'posts', postId);
    const unsubscribe = onSnapshot(
      postRef,
      (snap) => {
        if (!snap.exists()) {
          setPost(null);
          setPostNotFound(true);
        } else {
          setPost({ id: snap.id, ...snap.data() } as Post);
          setPostNotFound(false);
        }
        setIsLoadingPost(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `posts/${postId}`);
        setIsLoadingPost(false);
      }
    );

    return unsubscribe;
  }, [postId]);

  const publisherId = post?.authorId || post?.author?.id || '';

  // Load publisher profile info (bio, followersCount) once per publisher
  useEffect(() => {
    let cancelled = false;
    if (!publisherId) {
      setPublisherProfile(null);
      return;
    }
    async function loadPublisher() {
      try {
        const snap = await getDoc(doc(db, 'users', publisherId));
        if (cancelled) return;
        if (snap.exists()) {
          setPublisherProfile({ id: snap.id, ...snap.data() } as User);
        } else {
          setPublisherProfile(null);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${publisherId}`);
      }
    }
    loadPublisher();
    return () => {
      cancelled = true;
    };
  }, [publisherId]);

  // Load other longform videos from the same creator (one-time bounded read)
  useEffect(() => {
    let cancelled = false;
    if (!publisherId) {
      setCreatorVideos([]);
      return;
    }

    async function loadCreatorVideos() {
      setIsLoadingCreatorVideos(true);
      try {
        const q = query(
          collection(db, 'posts'),
          where('authorId', '==', publisherId),
          limit(25)
        );
        const snap = await getDocs(q);
        if (cancelled) return;
        const list: Post[] = snap.docs
          .map((d) => ({ id: d.id, ...d.data() } as Post))
          .filter((p) => {
            if (p.id === postId) return false;
            if (isMockOrTestPostId(p.id)) return false;
            if (p.isShort || p.type === 'short') return false;
            return Boolean(p.isLong || p.type === 'long' || p.type === 'video' || p.videoUrl);
          });
        const sorted = deduplicatePosts(list).sort((a, b) => {
          const tA = a.createdAtEpoch || getTimestampEpoch(a.createdAt || a.timestamp);
          const tB = b.createdAtEpoch || getTimestampEpoch(b.createdAt || b.timestamp);
          return tB - tA;
        });
        setCreatorVideos(sorted);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `posts?authorId=${publisherId}`);
        if (!cancelled) setCreatorVideos([]);
      } finally {
        if (!cancelled) setIsLoadingCreatorVideos(false);
      }
    }

    loadCreatorVideos();
    return () => {
      cancelled = true;
    };
  }, [publisherId, postId]);

  // Load current user's love/follow/bookmark states
  useEffect(() => {
    let cancelled = false;
    if (!currentUser?.id || !postId) {
      setIsLoved(false);
      setIsBookmarked(false);
      setIsFollowing(false);
      return;
    }

    async function loadUserEngagement() {
      try {
        const [voteSnap, userSnap] = await Promise.all([
          getDoc(doc(db, 'votes', `${currentUser!.id}_${postId}`)),
          getDoc(doc(db, 'users', currentUser!.id)),
        ]);
        if (cancelled) return;
        setIsLoved(voteSnap.exists() && voteSnap.data()?.vote === 'up');

        if (userSnap.exists()) {
          const userData = userSnap.data() as User;
          const saved = Array.isArray(userData.savedPostIds) ? userData.savedPostIds : [];
          const following = Array.isArray(userData.followingIds) ? userData.followingIds : [];
          setIsBookmarked(saved.includes(postId));
          setIsFollowing(Boolean(publisherId && following.includes(publisherId)));
        } else {
          setIsBookmarked(false);
          setIsFollowing(false);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${currentUser!.id}`);
      }
    }

    loadUserEngagement();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, postId, publisherId]);

  // Live bounded comments subscription
  useEffect(() => {
    if (!postId) return;
    setIsLoadingComments(true);
    const commentsQuery = query(
      collection(db, 'comments'),
      where('postId', '==', postId),
      limit(100)
    );

    const unsubscribe = onSnapshot(
      commentsQuery,
      (snapshot) => {
        const list: Comment[] = snapshot.docs
          .map((d) => ({ id: d.id, ...d.data() } as Comment))
          .filter((c) => !c.parentId)
          .sort((a, b) => {
            const tA = a.createdAtEpoch || getTimestampEpoch(a.createdAt || a.timestamp);
            const tB = b.createdAtEpoch || getTimestampEpoch(b.createdAt || b.timestamp);
            return tB - tA;
          });
        setComments(list);
        setIsLoadingComments(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `comments?postId=${postId}`);
        setIsLoadingComments(false);
      }
    );

    return unsubscribe;
  }, [postId]);

  useEffect(() => {
    if (post?.title) {
      document.title = `${post.title} — Buvaki`;
    }
  }, [post?.title]);

  const handleToggleFollow = async () => {
    if (!publisherId) return;
    if (!currentUser) {
      await onSignIn();
      return;
    }
    if (isTogglingFollow) return;

    const nextFollow = !isFollowing;
    const delta = nextFollow ? 1 : -1;
    setIsFollowing(nextFollow);
    setPublisherProfile((prev) =>
      prev
        ? { ...prev, followersCount: Math.max(0, (prev.followersCount || 0) + delta) }
        : prev
    );
    setIsTogglingFollow(true);

    try {
      await setDoc(
        doc(db, 'users', currentUser.id),
        { followingIds: nextFollow ? arrayUnion(publisherId) : arrayRemove(publisherId) },
        { merge: true }
      );
      await setDoc(
        doc(db, 'users', publisherId),
        { followersCount: increment(delta) },
        { merge: true }
      );
    } catch (err) {
      setIsFollowing(!nextFollow);
      setPublisherProfile((prev) =>
        prev
          ? { ...prev, followersCount: Math.max(0, (prev.followersCount || 0) - delta) }
          : prev
      );
      handleFirestoreError(err, OperationType.UPDATE, `users/${publisherId}`);
    } finally {
      setIsTogglingFollow(false);
    }
  };

  const handleToggleLove = async () => {
    if (!post) return;
    if (!currentUser) {
      await onSignIn();
      return;
    }
    if (isTogglingLove) return;

    const prevLoved = isLoved;
    setIsLoved(!prevLoved);
    setIsTogglingLove(true);

    try {
      await dbVote(currentUser.id, post.id, 'post', 'up');
    } catch (err) {
      setIsLoved(prevLoved);
      handleFirestoreError(err, OperationType.WRITE, `votes/${currentUser.id}_${post.id}`);
    } finally {
      setIsTogglingLove(false);
    }
  };

  const handleToggleBookmark = async () => {
    if (!post) return;
    if (!currentUser) {
      await onSignIn();
      return;
    }
    if (isTogglingBookmark) return;

    const nextSaved = !isBookmarked;
    const delta = nextSaved ? 1 : -1;
    setIsBookmarked(nextSaved);
    setIsTogglingBookmark(true);

    try {
      await setDoc(
        doc(db, 'users', currentUser.id),
        { savedPostIds: nextSaved ? arrayUnion(post.id) : arrayRemove(post.id) },
        { merge: true }
      );
      await updateDoc(doc(db, 'posts', post.id), {
        bookmarkCount: increment(delta),
      });
    } catch (err) {
      setIsBookmarked(!nextSaved);
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    } finally {
      setIsTogglingBookmark(false);
    }
  };

  const handleDownload = async () => {
    if (!post || !isPlayableUrl(post.videoUrl)) return;
    try {
      const link = document.createElement('a');
      link.href = post.videoUrl!;
      link.download = `${(post.title || 'video').replace(/[^a-zA-Z0-9_-]+/g, '_')}.mp4`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      await updateDoc(doc(db, 'posts', post.id), {
        downloadCount: increment(1),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleShare = async () => {
    if (!post) return;
    const shareUrl = `${window.location.origin}/watch/${post.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 1800);
      await updateDoc(doc(db, 'posts', post.id), {
        shareCount: increment(1),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!post || !currentUser) return;
    const trimmed = commentText.trim();
    if (!trimmed || isPostingComment) return;

    setIsPostingComment(true);
    setCommentError(null);

    try {
      await dbAddComment(post.id, trimmed, currentUser, null);
      setCommentText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'comments');
      setCommentError('Could not post your comment. Please try again.');
    } finally {
      setIsPostingComment(false);
    }
  };

  if (isLoadingPost) {
    return (
      <section className="w-full min-h-screen lg:h-screen bg-white flex flex-col lg:flex-row">
        <div className="flex-1 min-w-0 aspect-video lg:aspect-auto lg:h-screen bg-[#111111] animate-pulse" />
        <div className="w-full lg:w-[300px] xl:w-[320px] shrink-0 lg:h-screen border-l border-[#0f0f0f]/10 bg-white animate-pulse" />
      </section>
    );
  }

  if (postNotFound || !post) {
    return (
      <section className="w-full min-h-screen bg-white flex items-center justify-center px-4">
        <div className="max-w-sm text-center">
          <div className="w-12 h-12 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-4">
            <Film className="w-6 h-6 text-[#ff235a]" />
          </div>
          <h1 className="text-base font-semibold text-[#0f0f0f]">Video not found</h1>
          <p className="mt-1.5 text-sm text-[#606060]">
            This video may have been removed or the link is incorrect.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-5 inline-flex items-center gap-2 h-9 px-4 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to home</span>
          </button>
        </div>
      </section>
    );
  }

  const canPlayVideo = isPlayableUrl(post.videoUrl) && !videoError;
  const loveCount = Math.max(0, post.score || 0);
  const commentCount = Math.max(comments.length, post.commentCount || 0);
  const bookmarkCount = Math.max(0, post.bookmarkCount || 0);
  const downloadCount = Math.max(0, post.downloadCount || 0);
  const shareCount = Math.max(0, post.shareCount || 0);

  const publisherName =
    publisherProfile?.username || post.author?.username || 'Unknown creator';
  const publisherHandle = publisherProfile?.handle || post.author?.handle || '';
  const publisherAvatar = publisherProfile?.avatar || post.author?.avatar || '';
  const publisherBio = publisherProfile?.bio || post.author?.bio || '';
  const followersCount = Math.max(0, publisherProfile?.followersCount || 0);
  const timestampSource = post.createdAt || post.timestamp;
  const viewsCount = Math.max(0, post.viewsCount || 0);
  const descriptionText = (post.content || '').trim();
  const hasLongDescription = descriptionText.length > 240;
  const displayedDescription =
    hasLongDescription && !isDescExpanded
      ? `${descriptionText.slice(0, 240).trimEnd()}...`
      : descriptionText;

  return (
    <section className="w-full min-h-screen lg:h-screen bg-white flex flex-col lg:flex-row lg:overflow-hidden">
      {/* Left Side: Full-screen Edge-to-edge Video Player (sharp corners) */}
      <div className="relative flex-1 min-w-0 w-full aspect-video lg:aspect-auto lg:h-screen bg-black rounded-none overflow-hidden flex items-center justify-center group">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to home"
          title="Back to home"
          className="absolute top-3 left-3 z-20 w-9 h-9 rounded-[10px] bg-black/55 hover:bg-black/80 text-white flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        {canPlayVideo ? (
          <video
            key={post.videoUrl}
            src={post.videoUrl}
            poster={post.imageUrl || undefined}
            controls
            autoPlay
            playsInline
            onError={() => setVideoError(true)}
            className="w-full h-full object-contain bg-black rounded-none"
          />
        ) : (
          <div className="relative w-full h-full flex items-center justify-center bg-black rounded-none">
            {post.imageUrl && !thumbFailed ? (
              <img
                src={post.imageUrl}
                alt={post.title}
                referrerPolicy="no-referrer"
                onError={() => setThumbFailed(true)}
                className="w-full h-full object-contain"
              />
            ) : (
              <Film className="w-12 h-12 text-white/30" />
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 py-3">
              <p className="text-xs sm:text-sm text-white/90">
                This video stream isn&apos;t available right now.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Right Side: Thin, Compact White Sidebar with Related & Comments Tabs */}
      <aside className="w-full lg:w-[300px] xl:w-[320px] shrink-0 lg:h-screen flex flex-col bg-white border-t lg:border-t-0 lg:border-l border-[#0f0f0f]/10 rounded-none">
        {/* Two Text-Only Tabs */}
        <div
          role="tablist"
          aria-label="Video panel tabs"
          className="grid grid-cols-2 border-b border-[#0f0f0f]/10 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'related'}
            onClick={() => onChangeTab('related')}
            className={`h-10 text-[13px] transition-colors border-b-2 -mb-px focus:outline-none ${
              activeTab === 'related'
                ? 'border-[#0f0f0f] text-[#0f0f0f] font-semibold'
                : 'border-transparent text-[#606060] hover:text-[#0f0f0f] font-medium'
            }`}
          >
            Related
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'comments'}
            onClick={() => onChangeTab('comments')}
            className={`h-10 text-[13px] transition-colors border-b-2 -mb-px focus:outline-none ${
              activeTab === 'comments'
                ? 'border-[#0f0f0f] text-[#0f0f0f] font-semibold'
                : 'border-transparent text-[#606060] hover:text-[#0f0f0f] font-medium'
            }`}
          >
            Comments
          </button>
        </div>

        {activeTab === 'related' ? (
          /* Related Tab: Publisher Info + Follow + Interaction Row */
          <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5 custom-scrollbar">
            {/* Publisher Profile Info + Follow Button */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/10 flex items-center justify-center">
                    {publisherAvatar && !publisherAvatarFailed ? (
                      <img
                        src={publisherAvatar}
                        alt={publisherName}
                        referrerPolicy="no-referrer"
                        onError={() => setPublisherAvatarFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs font-semibold text-[#0f0f0f]/80">
                        {getInitials(publisherName)}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#0f0f0f] truncate">
                      {publisherName}
                    </p>
                    <p className="text-xs text-[#606060] truncate tabular-nums">
                      {publisherHandle}
                      {followersCount > 0 && (
                        <>
                          {publisherHandle ? ' · ' : ''}
                          {formatCompactCount(followersCount)}{' '}
                          {followersCount === 1 ? 'follower' : 'followers'}
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleToggleFollow}
                  disabled={isTogglingFollow}
                  className={`h-8 px-3 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors disabled:opacity-60 ${
                    isFollowing
                      ? 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
                      : 'bg-[#0f0f0f] hover:bg-[#272727] text-white'
                  }`}
                >
                  {isFollowing ? (
                    <span>Following</span>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Follow</span>
                    </>
                  )}
                </button>
              </div>

              {publisherBio && (
                <p className="text-xs leading-relaxed text-[#606060] whitespace-pre-line break-words">
                  {publisherBio}
                </p>
              )}
            </div>

            {/* Video Description + Views + Publish Date & Time */}
            <div className="pt-4 border-t border-[#0f0f0f]/10 space-y-2">
              {displayedDescription ? (
                <p className="text-[13px] leading-relaxed text-[#0f0f0f]/90 whitespace-pre-line break-words">
                  {displayedDescription}
                </p>
              ) : (
                <p className="text-[13px] text-[#606060]">No description.</p>
              )}

              {hasLongDescription && (
                <button
                  type="button"
                  onClick={() => setIsDescExpanded((v) => !v)}
                  className="text-xs font-semibold text-[#0f0f0f] hover:underline"
                >
                  {isDescExpanded ? 'Show less' : 'Show more'}
                </button>
              )}

              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#606060] tabular-nums pt-0.5">
                <span>
                  {formatCompactCount(viewsCount)}{' '}
                  {viewsCount === 1 ? 'view' : 'views'}
                </span>
                <span aria-hidden="true">·</span>
                <time
                  dateTime={timestampSource}
                  title={formatFullExactDateTime(timestampSource)}
                >
                  {formatPublishDateTime(timestampSource)}
                </time>
              </div>
            </div>

            {/* Interaction Row: Love, Comment, Bookmark, Download, Share */}
            <div className="pt-4 border-t border-[#0f0f0f]/10 grid grid-cols-5 gap-1">
              <button
                type="button"
                onClick={handleToggleLove}
                disabled={isTogglingLove}
                aria-label="Love"
                aria-pressed={isLoved}
                className="flex flex-col items-center gap-1 py-2 rounded-[10px] hover:bg-[#f2f2f2] transition-colors disabled:opacity-60"
              >
                <Heart
                  className={`w-[19px] h-[19px] ${
                    isLoved ? 'fill-[#ff235a] text-[#ff235a]' : 'text-[#0f0f0f]'
                  }`}
                />
                <span className="text-[11px] font-medium text-[#606060] tabular-nums leading-none">
                  {formatCompactCount(loveCount)}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onChangeTab('comments')}
                aria-label="Comments"
                className="flex flex-col items-center gap-1 py-2 rounded-[10px] hover:bg-[#f2f2f2] transition-colors"
              >
                <MessageCircle className="w-[19px] h-[19px] text-[#0f0f0f]" />
                <span className="text-[11px] font-medium text-[#606060] tabular-nums leading-none">
                  {formatCompactCount(commentCount)}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleBookmark}
                disabled={isTogglingBookmark}
                aria-label="Bookmark"
                aria-pressed={isBookmarked}
                className="flex flex-col items-center gap-1 py-2 rounded-[10px] hover:bg-[#f2f2f2] transition-colors disabled:opacity-60"
              >
                <Bookmark
                  className={`w-[19px] h-[19px] ${
                    isBookmarked ? 'fill-[#0f0f0f] text-[#0f0f0f]' : 'text-[#0f0f0f]'
                  }`}
                />
                <span className="text-[11px] font-medium text-[#606060] tabular-nums leading-none">
                  {formatCompactCount(bookmarkCount)}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownload}
                disabled={!isPlayableUrl(post.videoUrl)}
                aria-label="Download"
                className="flex flex-col items-center gap-1 py-2 rounded-[10px] hover:bg-[#f2f2f2] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Download className="w-[19px] h-[19px] text-[#0f0f0f]" />
                <span className="text-[11px] font-medium text-[#606060] tabular-nums leading-none">
                  {formatCompactCount(downloadCount)}
                </span>
              </button>

              <button
                type="button"
                onClick={handleShare}
                aria-label="Share"
                className="flex flex-col items-center gap-1 py-2 rounded-[10px] hover:bg-[#f2f2f2] transition-colors"
              >
                {copiedShare ? (
                  <Check className="w-[19px] h-[19px] text-[#0f0f0f]" />
                ) : (
                  <Share2 className="w-[19px] h-[19px] text-[#0f0f0f]" />
                )}
                <span className="text-[11px] font-medium text-[#606060] tabular-nums leading-none">
                  {formatCompactCount(shareCount)}
                </span>
              </button>
            </div>

            {/* More Videos from the Same Creator (Single Column) */}
            <div className="pt-4 border-t border-[#0f0f0f]/10 space-y-3">
              <h3 className="text-xs font-semibold text-[#0f0f0f] truncate">
                More from {publisherName}
              </h3>

              {isLoadingCreatorVideos ? (
                <div className="space-y-3" aria-hidden="true">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <div key={i} className="space-y-2">
                      <div className="aspect-video w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
                      <div className="h-3.5 w-4/5 rounded bg-[#f2f2f2] animate-pulse" />
                      <div className="h-3 w-2/5 rounded bg-[#f2f2f2] animate-pulse" />
                    </div>
                  ))}
                </div>
              ) : creatorVideos.length === 0 ? (
                <p className="text-xs text-[#606060]">No other videos yet.</p>
              ) : (
                <div className="flex flex-col gap-3.5">
                  {creatorVideos.map((item) => (
                    <CreatorVideoCard
                      key={item.id}
                      post={item}
                      onSelect={onSelectPost}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          /* Comments Tab: Scrollable White Comments List + Pinned Composer */
          <>
            <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5 custom-scrollbar min-h-[220px]">
              {isLoadingComments ? (
                <div className="space-y-3.5" aria-hidden="true">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <div className="w-7 h-7 rounded-full bg-[#f2f2f2] animate-pulse shrink-0" />
                      <div className="flex-1 space-y-1.5 pt-0.5">
                        <div className="h-3 w-20 rounded bg-[#f2f2f2] animate-pulse" />
                        <div className="h-3.5 w-11/12 rounded bg-[#f2f2f2] animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : comments.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-[13px] font-medium text-[#0f0f0f]">No comments yet</p>
                  <p className="mt-1 text-xs text-[#606060]">
                    Be the first to share your thoughts.
                  </p>
                </div>
              ) : (
                comments.map((comment) => (
                  <CommentItem key={comment.id} comment={comment} />
                ))
              )}
            </div>

            <div className="p-2.5 border-t border-[#0f0f0f]/8 bg-white shrink-0">
              {currentUser ? (
                <form onSubmit={handleSubmitComment} className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.username}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-full object-cover ring-1 ring-black/10 shrink-0"
                    />
                    <div className="flex-1 flex items-center gap-1.5 rounded-[10px] bg-[#f4f4f4] px-2.5 h-9 focus-within:ring-1 focus-within:ring-[#0f0f0f]/30 transition-shadow">
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        disabled={isPostingComment}
                        placeholder="Add a comment..."
                        maxLength={2000}
                        className="w-full bg-transparent text-[13px] text-[#0f0f0f] placeholder-[#737373] focus:outline-none disabled:opacity-60"
                      />
                      <button
                        type="submit"
                        disabled={isPostingComment || !commentText.trim()}
                        aria-label="Post comment"
                        className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#0f0f0f] hover:bg-black/8 disabled:opacity-35 transition-colors shrink-0"
                      >
                        {isPostingComment ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                  {commentError && (
                    <p className="text-[11px] text-[#cc0000] pl-9">{commentError}</p>
                  )}
                </form>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="w-full h-9 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-[13px] font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  {isSigningIn ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  <span>Sign in to comment</span>
                </button>
              )}
            </div>
          </>
        )}
      </aside>
    </section>
  );
};

const CommentItem: React.FC<{ comment: Comment }> = ({ comment }) => {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const timestampSource = comment.createdAt || comment.timestamp;

  return (
    <div className="flex items-start gap-2 min-w-0">
      <div className="w-7 h-7 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/8 flex items-center justify-center">
        {comment.author?.avatar && !avatarFailed ? (
          <img
            src={comment.author.avatar}
            alt={comment.author.username}
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-[10px] font-semibold text-[#0f0f0f]/80">
            {getInitials(comment.author?.username)}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-[12px] font-semibold text-[#0f0f0f] truncate">
            {comment.author?.username || 'User'}
          </span>
          <time
            dateTime={timestampSource}
            title={formatFullExactDateTime(timestampSource)}
            className="text-[11px] text-[#606060] shrink-0 tabular-nums"
          >
            {formatRealTimestamp(timestampSource)}
          </time>
        </div>
        <p className="mt-0.5 text-[13px] leading-snug text-[#0f0f0f]/90 whitespace-pre-line break-words">
          {comment.content}
        </p>
      </div>
    </div>
  );
};

interface CreatorVideoCardProps {
  post: Post;
  onSelect: (post: Post) => void;
}

const CreatorVideoCard: React.FC<CreatorVideoCardProps> = ({ post, onSelect }) => {
  const [thumbFailed, setThumbFailed] = useState(false);
  const thumbnailSrc = post.imageUrl || '';
  const timestampSource = post.createdAt || post.timestamp;
  const viewsCount = Math.max(0, post.viewsCount || 0);

  return (
    <button
      type="button"
      onClick={() => onSelect(post)}
      className="group w-full text-left flex flex-col gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] rounded-[10px]"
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
          <div className="w-full h-full bg-[#1c1f26] flex items-center justify-center px-3 text-center">
            <Film className="w-6 h-6 text-white/35" />
          </div>
        )}
        {post.duration && post.duration.trim() && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-[6px] bg-black/80 text-white text-[11px] font-medium leading-none tabular-nums">
            {post.duration}
          </span>
        )}
      </div>

      <div className="min-w-0">
        <p className="text-[13px] font-semibold leading-snug text-[#0f0f0f] line-clamp-2 group-hover:text-black">
          {post.title}
        </p>
        <p className="mt-0.5 text-[11px] text-[#606060] tabular-nums truncate">
          {formatCompactCount(viewsCount)} {viewsCount === 1 ? 'view' : 'views'}
          <span className="mx-1" aria-hidden="true">·</span>
          <time
            dateTime={timestampSource}
            title={formatFullExactDateTime(timestampSource)}
          >
            {formatRealTimestamp(timestampSource)}
          </time>
        </p>
      </div>
    </button>
  );
};
