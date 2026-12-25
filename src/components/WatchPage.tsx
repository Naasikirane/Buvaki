import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Bookmark,
  Check,
  ChevronLeft,
  Download,
  Film,
  Heart,
  Loader2,
  Lock,
  LogIn,
  Plus,
  RefreshCw,
  Send,
  Share2,
  MessageCircle,
  WifiOff,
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
import { BejieItem } from '../lib/bejies';
import { BejieComposer, BejieComposerHandle } from './BejieComposer';
import { BejiePicker } from './BejiePicker';
import { BejieText } from './BejieText';
import { sendNotification } from '../lib/notifications';
import { getUserPrimaryLanguage, rankPosts } from '../lib/ranking';
import {
  formatFullExactDateTime,
  formatRealTimestamp,
  getTimestampEpoch,
  parseTimestampToDate,
} from '../lib/timeUtils';
import { useCountryCode } from '../lib/useCountryCode';
import {
  getWatchHistory,
  recordWatchHistory,
  WatchHistoryEntry,
} from '../lib/watchHistory';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  getDownloadLeaseStatus,
  getOfflineDownloadMeta,
  getOfflineVideoBlob,
  OFFLINE_DOWNLOADS_EVENT,
  OFFLINE_LEASE_DAYS,
  OfflineDownloadMeta,
  offlineMetaToPost,
  removeOfflineDownload,
  saveOfflineVideo,
  verifyOnlineAndRenew,
} from '../lib/offlineDownloads';
import { VideoPlayer } from './VideoPlayer';

export type WatchRightTab = 'related' | 'comments';

interface WatchPageProps {
  postId: string;
  initialPost?: Post | null;
  currentUser: User | null;
  activeTab: WatchRightTab;
  onChangeTab: (tab: WatchRightTab) => void;
  onBack: () => void;
  onSelectPost: (post: Post) => void;
  onOpenProfile?: (userId: string) => void;
  onOpenDownloads?: () => void;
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

type WatchSidebarTab = 'all' | 'creator' | 'related' | 'for-you';

let cachedCatalogPosts: Post[] | null = null;
let cachedCatalogFetchedAt = 0;
const CATALOG_CACHE_TTL_MS = 2 * 60_000;

function isLongformPost(p: Post): boolean {
  if (isMockOrTestPostId(p.id)) return false;
  if (p.isShort || p.type === 'short') return false;
  return Boolean(p.isLong || p.type === 'long' || p.type === 'video' || p.videoUrl);
}

function getPostEpoch(p: Post): number {
  return p.createdAtEpoch || getTimestampEpoch(p.createdAt || p.timestamp);
}

export const WatchPage: React.FC<WatchPageProps> = ({
  postId,
  initialPost = null,
  currentUser,
  activeTab,
  onChangeTab,
  onBack,
  onSelectPost,
  onOpenProfile,
  onOpenDownloads,
  onSignIn,
  isSigningIn = false,
}) => {
  const isOnline = useOnlineStatus();
  const [post, setPost] = useState<Post | null>(
    initialPost && initialPost.id === postId ? initialPost : null
  );
  const [isLoadingPost, setIsLoadingPost] = useState<boolean>(
    !(initialPost && initialPost.id === postId)
  );
  const [postNotFound, setPostNotFound] = useState(false);

  const [videoError, setVideoError] = useState(false);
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
  const [isBejiePickerOpen, setIsBejiePickerOpen] = useState(false);
  const commentComposerRef = useRef<BejieComposerHandle>(null);
  const bejieButtonRef = useRef<HTMLButtonElement>(null);

  const [creatorVideos, setCreatorVideos] = useState<Post[]>([]);
  const [isLoadingCreatorVideos, setIsLoadingCreatorVideos] = useState(false);

  const [catalogVideos, setCatalogVideos] = useState<Post[]>(() => cachedCatalogPosts || []);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState<boolean>(() => !cachedCatalogPosts);
  const [sidebarTab, setSidebarTab] = useState<WatchSidebarTab>('all');
  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [savedPostIds, setSavedPostIds] = useState<string[]>([]);
  const countryCode = useCountryCode();
  const userLanguage = useMemo(() => getUserPrimaryLanguage(), []);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryEntry[]>(() =>
    getWatchHistory()
  );

  // In-browser offline download state (29-day online check-in lease)
  const [offlineMeta, setOfflineMeta] = useState<OfflineDownloadMeta | null>(null);
  const [offlineBlobUrl, setOfflineBlobUrl] = useState<string | null>(null);
  const [offlineThumbUrl, setOfflineThumbUrl] = useState<string | null>(null);
  const [isDownloadingOffline, setIsDownloadingOffline] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState<number | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<{
    text: string;
    tone: 'neutral' | 'error';
  } | null>(null);
  const [isRenewingLease, setIsRenewingLease] = useState(false);
  const downloadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setVideoError(false);
    setPublisherAvatarFailed(false);
    setCopiedShare(false);
    setIsDescExpanded(false);
    setCommentError(null);
    setDownloadNotice(null);
    setDownloadPercent(null);
    if (downloadAbortRef.current) {
      downloadAbortRef.current.abort();
      downloadAbortRef.current = null;
    }
    setIsDownloadingOffline(false);
  }, [postId]);

  // Load any saved offline copy for this video from IndexedDB
  useEffect(() => {
    let cancelled = false;
    let activeVideoUrl: string | null = null;
    let activeThumbUrl: string | null = null;

    async function loadOfflineCopy() {
      const meta = await getOfflineDownloadMeta(postId);
      if (cancelled) return;
      setOfflineMeta(meta);

      if (!meta) {
        setOfflineBlobUrl(null);
        setOfflineThumbUrl(null);
        return;
      }

      // If we are offline (or post isn't loaded yet), immediately populate metadata so playback works offline
      setPost((prev) => prev || offlineMetaToPost(meta));
      setPostNotFound(false);
      setIsLoadingPost(false);

      if (meta.thumbnailBlob) {
        activeThumbUrl = URL.createObjectURL(meta.thumbnailBlob);
        setOfflineThumbUrl(activeThumbUrl);
      } else {
        setOfflineThumbUrl(null);
      }

      const blob = await getOfflineVideoBlob(postId);
      if (cancelled) return;
      if (blob) {
        activeVideoUrl = URL.createObjectURL(blob);
        setOfflineBlobUrl(activeVideoUrl);
      } else {
        setOfflineBlobUrl(null);
      }
    }

    loadOfflineCopy();

    const handleDownloadsChanged = () => {
      getOfflineDownloadMeta(postId).then((meta) => {
        if (!cancelled) setOfflineMeta(meta);
      });
    };
    window.addEventListener(OFFLINE_DOWNLOADS_EVENT, handleDownloadsChanged);

    return () => {
      cancelled = true;
      window.removeEventListener(OFFLINE_DOWNLOADS_EVENT, handleDownloadsChanged);
      if (activeVideoUrl) URL.revokeObjectURL(activeVideoUrl);
      if (activeThumbUrl) URL.revokeObjectURL(activeThumbUrl);
    };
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
          setPost((prev) => prev && offlineMeta?.id === postId ? prev : null);
          setPostNotFound(offlineMeta?.id !== postId);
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
  }, [postId, offlineMeta?.id]);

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

  // Load bounded video catalog once (cached briefly in memory for instant tab switching)
  useEffect(() => {
    let cancelled = false;
    const isFresh =
      cachedCatalogPosts && Date.now() - cachedCatalogFetchedAt < CATALOG_CACHE_TTL_MS;
    if (isFresh) {
      setCatalogVideos(cachedCatalogPosts!);
      setIsLoadingCatalog(false);
      return;
    }

    async function loadCatalog() {
      setIsLoadingCatalog(true);
      try {
        const q = query(collection(db, 'posts'), limit(60));
        const snap = await getDocs(q);
        if (cancelled) return;
        const list = deduplicatePosts(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() } as Post))
            .filter(isLongformPost)
        ).sort((a, b) => getPostEpoch(b) - getPostEpoch(a));
        cachedCatalogPosts = list;
        cachedCatalogFetchedAt = Date.now();
        setCatalogVideos(list);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'posts');
        if (!cancelled && !cachedCatalogPosts) setCatalogVideos([]);
      } finally {
        if (!cancelled) setIsLoadingCatalog(false);
      }
    }

    loadCatalog();
    return () => {
      cancelled = true;
    };
  }, [postId]);

  // Load current user's love/follow/bookmark states
  useEffect(() => {
    let cancelled = false;
    if (!currentUser?.id || !postId) {
      setIsLoved(false);
      setIsBookmarked(false);
      setIsFollowing(false);
      setFollowingIds([]);
      setSavedPostIds([]);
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
          setSavedPostIds(saved);
          setFollowingIds(following);
          setIsBookmarked(saved.includes(postId));
          setIsFollowing(Boolean(publisherId && following.includes(publisherId)));
        } else {
          setSavedPostIds([]);
          setFollowingIds([]);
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

  useEffect(() => {
    if (post && post.id && post.title) {
      recordWatchHistory(post);
      setWatchHistory(getWatchHistory());
    }
  }, [post?.id, post?.title]);

  // Increment real viewsCount once per browser session per video
  useEffect(() => {
    if (!postId || !post || post.id !== postId) return;
    const viewKey = `buvaki_viewed_${postId}`;
    try {
      if (sessionStorage.getItem(viewKey)) return;
      sessionStorage.setItem(viewKey, '1');
    } catch {
      return;
    }
    updateDoc(doc(db, 'posts', postId), {
      viewsCount: increment(1),
    }).catch(() => {
      // Non-blocking best-effort metric update
    });
  }, [postId, post?.id]);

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
      if (nextFollow && publisherId !== currentUser.id) {
        sendNotification({
          recipientId: publisherId,
          actor: currentUser,
          type: 'follow',
          title: `${currentUser.username} followed you`,
          message: 'Tap to view their profile.',
          targetUserId: currentUser.id,
        });
      }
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
      if (!prevLoved && publisherId && publisherId !== currentUser.id) {
        sendNotification({
          recipientId: publisherId,
          actor: currentUser,
          type: 'like',
          title: `${currentUser.username} liked your video`,
          message: post.title,
          targetPostId: post.id,
        });
      }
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
    if (!post) return;

    // Cancel active in-browser download
    if (isDownloadingOffline && downloadAbortRef.current) {
      downloadAbortRef.current.abort();
      downloadAbortRef.current = null;
      setIsDownloadingOffline(false);
      setDownloadPercent(null);
      setDownloadNotice({ text: 'Download canceled.', tone: 'neutral' });
      return;
    }

    // Already saved inside Buvaki — remove from browser offline storage
    if (offlineMeta) {
      await removeOfflineDownload(post.id);
      if (offlineBlobUrl) {
        URL.revokeObjectURL(offlineBlobUrl);
      }
      if (offlineThumbUrl) {
        URL.revokeObjectURL(offlineThumbUrl);
      }
      setOfflineMeta(null);
      setOfflineBlobUrl(null);
      setOfflineThumbUrl(null);
      setDownloadNotice({ text: 'Removed from Buvaki Downloads.', tone: 'neutral' });
      return;
    }

    if (!isPlayableUrl(post.videoUrl)) return;
    if (!isOnline) {
      setDownloadNotice({
        text: 'Connect to the internet to download this video into Buvaki.',
        tone: 'error',
      });
      return;
    }

    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setIsDownloadingOffline(true);
    setDownloadPercent(0);
    setDownloadNotice(null);

    try {
      const savedMeta = await saveOfflineVideo(
        post,
        (progress) => {
          setDownloadPercent(progress.percent);
        },
        controller.signal
      );
      setOfflineMeta(savedMeta);
      const blob = await getOfflineVideoBlob(post.id);
      if (blob) {
        setOfflineBlobUrl(URL.createObjectURL(blob));
      }
      if (savedMeta.thumbnailBlob) {
        setOfflineThumbUrl(URL.createObjectURL(savedMeta.thumbnailBlob));
      }
      setDownloadNotice({
        text: `Saved inside Buvaki for offline viewing (reconnect every ${OFFLINE_LEASE_DAYS} days).`,
        tone: 'neutral',
      });

      try {
        await updateDoc(doc(db, 'posts', post.id), {
          downloadCount: increment(1),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `posts/${post.id}`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setDownloadNotice({
        text:
          err instanceof Error
            ? err.message
            : 'Could not save this video for offline viewing.',
        tone: 'error',
      });
    } finally {
      downloadAbortRef.current = null;
      setIsDownloadingOffline(false);
      setDownloadPercent(null);
    }
  };

  const handleVerifyLeaseOnline = async () => {
    if (isRenewingLease) return;
    setIsRenewingLease(true);
    const ok = await verifyOnlineAndRenew();
    if (ok) {
      const refreshed = await getOfflineDownloadMeta(postId);
      setOfflineMeta(refreshed);
      setDownloadNotice({
        text: `Renewed for ${OFFLINE_LEASE_DAYS} days of offline playback.`,
        tone: 'neutral',
      });
    } else {
      setDownloadNotice({
        text: 'Still offline. Connect to the internet to renew offline playback.',
        tone: 'error',
      });
    }
    setIsRenewingLease(false);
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

  const submitCommentValue = async () => {
    if (!post || !currentUser) return;
    const trimmed = commentText.trim();
    if (!trimmed || isPostingComment) return;

    setIsPostingComment(true);
    setCommentError(null);

    try {
      await dbAddComment(post.id, trimmed, currentUser, null);
      setCommentText('');
      commentComposerRef.current?.clear();
      setIsBejiePickerOpen(false);
      if (publisherId && publisherId !== currentUser.id) {
        sendNotification({
          recipientId: publisherId,
          actor: currentUser,
          type: 'comment',
          title: `${currentUser.username} commented`,
          message: trimmed.replace(/:bejie_[a-z_]+:/g, '🍓'),
          targetPostId: post.id,
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'comments');
      setCommentError('Could not post your comment. Please try again.');
    } finally {
      setIsPostingComment(false);
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitCommentValue();
  };

  const handleInsertBejie = (bejie: BejieItem) => {
    commentComposerRef.current?.insertBejie(bejie);
  };

  const upNextPost = useMemo(() => {
    if (!postId) return null;
    const others = catalogVideos.filter((p) => p.id !== postId);
    if (others.length === 0) return null;
    const ranked = rankPosts(others, {
      mode: 'related',
      currentPost: post,
      userCountry: countryCode,
      userLanguage,
      followingIds,
      savedPostIds,
      watchHistory,
    });
    const oneDayAgo = Date.now() - 86_400_000;
    const recentlyWatchedIds = new Set(
      watchHistory.filter((h) => h.watchedAt > oneDayAgo).map((h) => h.id)
    );
    return ranked.find((p) => !recentlyWatchedIds.has(p.id)) || ranked[0] || null;
  }, [
    postId,
    post,
    catalogVideos,
    countryCode,
    userLanguage,
    followingIds,
    savedPostIds,
    watchHistory,
  ]);

  if (isLoadingPost) {
    return (
      <section className="w-full min-h-screen bg-white pt-14">
        <div className="w-full max-w-[1720px] mx-auto px-4 sm:px-5 lg:px-6 pt-5 pb-12 flex flex-col lg:flex-row lg:items-start gap-6">
          <div className="flex-1 min-w-0 space-y-4">
            <div className="aspect-video w-full rounded-[12px] bg-[#111111] animate-pulse" />
            <div className="h-6 w-3/4 rounded-[8px] bg-[#f2f2f2] animate-pulse" />
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f2f2f2] animate-pulse" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-28 rounded bg-[#f2f2f2] animate-pulse" />
                  <div className="h-3 w-20 rounded bg-[#f2f2f2] animate-pulse" />
                </div>
              </div>
              <div className="h-9 w-48 rounded-[10px] bg-[#f2f2f2] animate-pulse" />
            </div>
            <div className="h-24 w-full rounded-[12px] bg-[#f2f2f2] animate-pulse" />
          </div>
          <aside className="w-full lg:w-[360px] xl:w-[400px] shrink-0 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex gap-2.5">
                <div className="w-40 aspect-video rounded-[8px] bg-[#f2f2f2] animate-pulse shrink-0" />
                <div className="flex-1 space-y-2 py-0.5">
                  <div className="h-3.5 w-full rounded bg-[#f2f2f2] animate-pulse" />
                  <div className="h-3.5 w-2/3 rounded bg-[#f2f2f2] animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-[#f2f2f2] animate-pulse" />
                </div>
              </div>
            ))}
          </aside>
        </div>
      </section>
    );
  }

  if (postNotFound || !post) {
    return (
      <section className="w-full min-h-screen bg-white pt-14 flex items-center justify-center px-4">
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
            <ChevronLeft className="w-4 h-4" />
            <span>Back to home</span>
          </button>
        </div>
      </section>
    );
  }

  const offlineLease = offlineMeta ? getDownloadLeaseStatus(offlineMeta) : null;
  const isOfflineLeaseBlocked = Boolean(
    !isOnline && offlineMeta && offlineLease?.expired
  );
  const useOfflinePlayback = Boolean(
    offlineBlobUrl && !isOfflineLeaseBlocked && (!isOnline || !isPlayableUrl(post.videoUrl) || videoError)
  );
  const effectiveVideoSrc = useOfflinePlayback
    ? offlineBlobUrl || undefined
    : offlineBlobUrl && !isOfflineLeaseBlocked
    ? offlineBlobUrl
    : post.videoUrl;
  const effectivePoster = offlineThumbUrl || post.imageUrl || undefined;
  const canPlayVideo = Boolean(
    !isOfflineLeaseBlocked &&
      ((offlineBlobUrl && !isOfflineLeaseBlocked) || (isPlayableUrl(post.videoUrl) && !videoError))
  );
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
  const hasLongDescription = descriptionText.length > 260;
  const displayedDescription =
    hasLongDescription && !isDescExpanded
      ? `${descriptionText.slice(0, 260).trimEnd()}...`
      : descriptionText;

  return (
    <section className="w-full min-h-screen bg-white pt-14">
      <div className="w-full max-w-[1720px] mx-auto px-4 sm:px-5 lg:px-6 pt-5 pb-14 flex flex-col lg:flex-row lg:items-start gap-6">
        {/* Left Primary Column: Curved Video Player, Title, Creator, Description, Comments */}
        <div className="flex-1 min-w-0">
          {/* Slightly curved widescreen video player */}
          <div className="relative aspect-video w-full bg-black rounded-[12px] overflow-hidden ring-1 ring-black/8">
            {isOfflineLeaseBlocked ? (
              <div className="w-full h-full flex flex-col items-center justify-center bg-[#0f0f0f] text-white px-6 text-center">
                <div className="w-12 h-12 rounded-full bg-white/10 flex items-center justify-center mb-3">
                  <Lock className="w-5 h-5 text-white" />
                </div>
                <h2 className="text-base font-semibold">
                  Reconnect to continue watching offline
                </h2>
                <p className="mt-1.5 text-xs text-white/70 max-w-sm leading-relaxed">
                  Offline downloads require an internet check-in at least once every{' '}
                  {OFFLINE_LEASE_DAYS} days. Connect once to unlock this video again.
                </p>
                <button
                  type="button"
                  onClick={handleVerifyLeaseOnline}
                  disabled={isRenewingLease}
                  className="mt-4 h-9 px-4 rounded-[10px] bg-white text-[#0f0f0f] text-sm font-medium inline-flex items-center gap-2 hover:bg-white/90 transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${isRenewingLease ? 'animate-spin' : ''}`} />
                  <span>Verify online</span>
                </button>
              </div>
            ) : (
              <VideoPlayer
                src={effectiveVideoSrc}
                poster={effectivePoster}
                title={post.title}
                autoPlay
                canPlay={canPlayVideo}
                upNext={
                  upNextPost
                    ? {
                        id: upNextPost.id,
                        title: upNextPost.title,
                        thumbnailUrl: upNextPost.imageUrl || undefined,
                        authorName: upNextPost.author?.username || undefined,
                        duration: upNextPost.duration || undefined,
                      }
                    : null
                }
                onPlayNext={
                  upNextPost ? () => onSelectPost(upNextPost) : undefined
                }
                onError={() => {
                  if (!offlineBlobUrl) setVideoError(true);
                }}
              />
            )}
          </div>

          {offlineMeta && !isOfflineLeaseBlocked && !isOnline && (
            <div className="mt-2.5 flex items-center gap-2 text-xs text-[#606060]">
              <WifiOff className="w-3.5 h-3.5 text-[#ff235a]" />
              <span>
                Playing from Buvaki Downloads ·{' '}
                {offlineLease?.remainingDays}{' '}
                {offlineLease?.remainingDays === 1 ? 'day' : 'days'} left before check-in
              </span>
            </div>
          )}

          {/* Video Title */}
          <h1 className="mt-3.5 text-[18px] sm:text-[20px] font-bold leading-[1.3] tracking-[-0.015em] text-[#0f0f0f] break-words">
            {post.title}
          </h1>

          {/* Creator Info & Action Buttons Row */}
          <div className="mt-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            {/* Creator Profile + Follow */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => publisherId && onOpenProfile?.(publisherId)}
                disabled={!publisherId || !onOpenProfile}
                className="flex items-center gap-2.5 min-w-0 text-left focus:outline-none group disabled:cursor-default"
              >
                <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/10 flex items-center justify-center">
                  {publisherAvatar && !publisherAvatarFailed ? (
                    <img
                      src={publisherAvatar}
                      alt={publisherName}
                      width={40}
                      height={40}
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
                  <p className="text-[15px] font-semibold text-[#0f0f0f] truncate group-hover:underline leading-tight">
                    {publisherName}
                  </p>
                  <p className="mt-0.5 text-[12px] text-[#606060] truncate tabular-nums leading-tight">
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
              </button>

              <button
                type="button"
                onClick={handleToggleFollow}
                disabled={isTogglingFollow}
                className={`h-9 px-4 rounded-[10px] text-[13px] font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-60 ${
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

            {/* Action Buttons: Love, Save, Download, Share */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
              <button
                type="button"
                onClick={handleToggleLove}
                disabled={isTogglingLove}
                aria-label="Love"
                aria-pressed={isLoved}
                className="h-9 px-3.5 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 shrink-0 tabular-nums"
              >
                <Heart
                  className={`w-[17px] h-[17px] ${
                    isLoved ? 'fill-[#ff235a] text-[#ff235a]' : 'text-[#0f0f0f]'
                  }`}
                />
                <span>{formatCompactCount(loveCount)}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleBookmark}
                disabled={isTogglingBookmark}
                aria-label="Bookmark"
                aria-pressed={isBookmarked}
                className="h-9 px-3.5 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 shrink-0 tabular-nums"
              >
                <Bookmark
                  className={`w-[17px] h-[17px] ${
                    isBookmarked ? 'fill-[#0f0f0f] text-[#0f0f0f]' : 'text-[#0f0f0f]'
                  }`}
                />
                <span>{bookmarkCount > 0 ? formatCompactCount(bookmarkCount) : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownload}
                disabled={!isPlayableUrl(post.videoUrl) && !offlineMeta && !isDownloadingOffline}
                aria-label={
                  isDownloadingOffline
                    ? 'Cancel download'
                    : offlineMeta
                    ? 'Remove offline download'
                    : 'Save offline in Buvaki'
                }
                data-tooltip={
                  isDownloadingOffline
                    ? 'Click to cancel'
                    : offlineMeta
                    ? 'Saved inside Buvaki — click to remove'
                    : 'Save inside Buvaki for offline viewing'
                }
                data-tooltip-placement="top"
                className={`h-9 px-3.5 rounded-[10px] text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0 tabular-nums ${
                  offlineMeta
                    ? 'bg-[#0f0f0f] text-white hover:bg-[#272727]'
                    : 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
                }`}
              >
                {isDownloadingOffline ? (
                  <>
                    <Loader2 className="w-[16px] h-[16px] animate-spin" />
                    <span>{downloadPercent !== null ? `${downloadPercent}%` : 'Saving...'}</span>
                  </>
                ) : offlineMeta ? (
                  <>
                    <Check className="w-[16px] h-[16px]" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Download className="w-[17px] h-[17px] text-[#0f0f0f]" />
                    <span>{downloadCount > 0 ? formatCompactCount(downloadCount) : 'Download'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleShare}
                aria-label="Share"
                className="h-9 px-3.5 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors shrink-0 tabular-nums"
              >
                {copiedShare ? (
                  <Check className="w-[17px] h-[17px] text-[#0f0f0f]" />
                ) : (
                  <Share2 className="w-[17px] h-[17px] text-[#0f0f0f]" />
                )}
                <span>
                  {copiedShare
                    ? 'Copied'
                    : shareCount > 0
                    ? formatCompactCount(shareCount)
                    : 'Share'}
                </span>
              </button>
            </div>
          </div>

          {downloadNotice && (
            <div
              role="status"
              className={`mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs ${
                downloadNotice.tone === 'error' ? 'text-[#ff235a]' : 'text-[#606060]'
              }`}
            >
              <span>{downloadNotice.text}</span>
              {onOpenDownloads && offlineMeta && (
                <button
                  type="button"
                  onClick={onOpenDownloads}
                  className="font-semibold text-[#0f0f0f] underline hover:opacity-80"
                >
                  Open Downloads
                </button>
              )}
            </div>
          )}

          {/* Description Card Below Video Player */}
          <div className="mt-4 rounded-[12px] bg-[#f2f2f2]/85 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] font-semibold text-[#0f0f0f] tabular-nums">
              <span>
                {formatCompactCount(viewsCount)}{' '}
                {viewsCount === 1 ? 'view' : 'views'}
              </span>
              <span aria-hidden="true" className="text-[#606060]">·</span>
              <time
                dateTime={timestampSource}
                title={formatFullExactDateTime(timestampSource)}
              >
                {formatPublishDateTime(timestampSource)}
              </time>
            </div>

            {displayedDescription ? (
              <p className="text-[14px] leading-relaxed text-[#0f0f0f]/90 whitespace-pre-line break-words">
                {displayedDescription}
              </p>
            ) : (
              <p className="text-[13px] text-[#606060]">No description provided.</p>
            )}

            {publisherBio && isDescExpanded && (
              <p className="pt-2 border-t border-[#0f0f0f]/10 text-[12px] leading-relaxed text-[#606060] whitespace-pre-line break-words">
                <span className="font-semibold text-[#0f0f0f]">{publisherName}:</span>{' '}
                {publisherBio}
              </p>
            )}

            {hasLongDescription && (
              <button
                type="button"
                onClick={() => setIsDescExpanded((v) => !v)}
                className="text-[13px] font-semibold text-[#0f0f0f] hover:underline pt-0.5"
              >
                {isDescExpanded ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>

          {/* Comments Section Below Description */}
          <div className="mt-6 pt-5 border-t border-[#0f0f0f]/10">
            <div className="flex items-center gap-2 mb-4">
              <MessageCircle className="w-5 h-5 text-[#0f0f0f]" />
              <h2 className="text-[16px] font-bold text-[#0f0f0f] tabular-nums">
                {formatCompactCount(commentCount)}{' '}
                {commentCount === 1 ? 'Comment' : 'Comments'}
              </h2>
            </div>

            {/* Comment Composer */}
            <div className="mb-6">
              {currentUser ? (
                <form onSubmit={handleSubmitComment} className="space-y-1.5">
                  <div className="flex items-start gap-3">
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.username}
                      width={36}
                      height={36}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover ring-1 ring-black/10 shrink-0 mt-0.5"
                    />
                    <div className="relative flex-1 flex items-center gap-1.5 rounded-[10px] bg-[#f4f4f4] pl-3.5 pr-1.5 min-h-[40px] py-1 focus-within:ring-1 focus-within:ring-[#0f0f0f]/30 transition-shadow">
                      <BejieComposer
                        ref={commentComposerRef}
                        value={commentText}
                        onChange={setCommentText}
                        onSubmit={submitCommentValue}
                        disabled={isPostingComment}
                        placeholder="Add a comment..."
                        maxLength={2000}
                      />
                      <button
                        ref={bejieButtonRef}
                        type="button"
                        onClick={() => setIsBejiePickerOpen((prev) => !prev)}
                        disabled={isPostingComment}
                        aria-label="Add Bejie"
                        aria-expanded={isBejiePickerOpen}
                        data-tooltip="Bejies"
                        data-tooltip-placement="top"
                        className={`w-7 h-7 rounded-[7px] flex items-center justify-center transition-colors shrink-0 disabled:opacity-35 ${
                          isBejiePickerOpen ? 'bg-[#ff235a]/12' : 'hover:bg-black/8'
                        }`}
                      >
                        <img
                          src="/bejies/bejie_cute.png"
                          alt=""
                          aria-hidden="true"
                          className="w-5 h-5 object-contain"
                        />
                      </button>
                      <button
                        type="submit"
                        disabled={isPostingComment || !commentText.trim()}
                        aria-label="Post comment"
                        data-tooltip="Post comment"
                        data-tooltip-placement="top"
                        className="w-7 h-7 rounded-[7px] flex items-center justify-center text-[#0f0f0f] hover:bg-black/8 disabled:opacity-35 transition-colors shrink-0"
                      >
                        {isPostingComment ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </button>

                      {isBejiePickerOpen && (
                        <BejiePicker
                          anchorRef={bejieButtonRef}
                          onSelect={handleInsertBejie}
                          onClose={() => setIsBejiePickerOpen(false)}
                        />
                      )}
                    </div>
                  </div>
                  {commentError && (
                    <p className="text-xs text-[#cc0000] pl-12">{commentError}</p>
                  )}
                </form>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="h-10 px-4 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-[13px] font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-60"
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

            {/* Comments List */}
            {isLoadingComments ? (
              <div className="space-y-4" aria-hidden="true">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#f2f2f2] animate-pulse shrink-0" />
                    <div className="flex-1 space-y-1.5 pt-0.5">
                      <div className="h-3 w-24 rounded bg-[#f2f2f2] animate-pulse" />
                      <div className="h-3.5 w-3/4 rounded bg-[#f2f2f2] animate-pulse" />
                    </div>
                  </div>
                ))}
              </div>
            ) : comments.length === 0 ? (
              <div className="py-8 text-center rounded-[12px] bg-[#fafafa]">
                <p className="text-[14px] font-medium text-[#0f0f0f]">No comments yet</p>
                <p className="mt-1 text-xs text-[#606060]">
                  Be the first to share your thoughts.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {comments.map((comment) => (
                  <CommentItem key={comment.id} comment={comment} />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar: 4 Filter Tabs — All, From [creator], Related, For you */}
        <WatchSidebar
          activeTab={sidebarTab}
          onChangeTab={setSidebarTab}
          publisherName={publisherName}
          publisherId={publisherId}
          currentPost={post}
          currentPostId={postId}
          catalogVideos={catalogVideos}
          creatorVideos={creatorVideos}
          followingIds={followingIds}
          savedPostIds={savedPostIds}
          userCountry={countryCode}
          userLanguage={userLanguage}
          watchHistory={watchHistory}
          isLoadingCatalog={isLoadingCatalog}
          isLoadingCreatorVideos={isLoadingCreatorVideos}
          onSelectPost={onSelectPost}
        />
      </div>
    </section>
  );
};

const CommentItem: React.FC<{ comment: Comment }> = ({ comment }) => {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const timestampSource = comment.createdAt || comment.timestamp;

  return (
    <div className="flex items-start gap-3 min-w-0">
      <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/8 flex items-center justify-center">
        {comment.author?.avatar && !avatarFailed ? (
          <img
            src={comment.author.avatar}
            alt={comment.author.username}
            width={32}
            height={32}
            loading="lazy"
            decoding="async"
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
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-[13px] font-semibold text-[#0f0f0f] truncate">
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
        <p className="mt-0.5 text-[14px] leading-snug text-[#0f0f0f]/90 whitespace-pre-line break-words">
          <BejieText text={comment.content} />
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
      className="group w-full text-left flex items-start gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] rounded-[8px]"
    >
      <div className="relative aspect-video w-40 shrink-0 rounded-[8px] overflow-hidden bg-[#f2f2f2] ring-1 ring-inset ring-black/5">
        {thumbnailSrc && !thumbFailed ? (
          <img
            src={thumbnailSrc}
            alt={post.title}
            width={320}
            height={180}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setThumbFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full bg-[#1c1f26] flex items-center justify-center px-3 text-center">
            <Film className="w-5 h-5 text-white/35" />
          </div>
        )}
        {post.duration && post.duration.trim() && (
          <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-[5px] bg-black/80 text-white text-[11px] font-medium leading-none tabular-nums">
            {post.duration}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1 py-0.5">
        <p className="text-[13px] font-semibold leading-snug text-[#0f0f0f] line-clamp-2 group-hover:text-black">
          {post.title}
        </p>
        <p className="mt-1 text-[12px] text-[#606060] truncate">
          {post.author?.username || 'Creator'}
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

interface WatchSidebarProps {
  activeTab: WatchSidebarTab;
  onChangeTab: (tab: WatchSidebarTab) => void;
  publisherName: string;
  publisherId: string;
  currentPost: Post | null;
  currentPostId: string;
  catalogVideos: Post[];
  creatorVideos: Post[];
  followingIds: string[];
  savedPostIds: string[];
  userCountry: string | null;
  userLanguage: string | null;
  watchHistory: WatchHistoryEntry[];
  isLoadingCatalog: boolean;
  isLoadingCreatorVideos: boolean;
  onSelectPost: (post: Post) => void;
}

const WatchSidebar: React.FC<WatchSidebarProps> = ({
  activeTab,
  onChangeTab,
  publisherName,
  publisherId,
  currentPost,
  currentPostId,
  catalogVideos,
  creatorVideos,
  followingIds,
  savedPostIds,
  userCountry,
  userLanguage,
  watchHistory,
  isLoadingCatalog,
  isLoadingCreatorVideos,
  onSelectPost,
}) => {
  const displayedVideos = useMemo(() => {
    const others = catalogVideos.filter((p) => p.id !== currentPostId);

    if (activeTab === 'creator') {
      if (creatorVideos.length > 0) return creatorVideos;
      return others.filter((p) => (p.authorId || p.author?.id) === publisherId);
    }

    if (activeTab === 'all') {
      return rankPosts(others, { mode: 'latest' });
    }

    if (activeTab === 'related') {
      return rankPosts(others, {
        mode: 'related',
        currentPost,
        userCountry,
        userLanguage,
        watchHistory,
      });
    }

    // 'for-you': unified weighted ranking score with diversity pass
    return rankPosts(others, {
      mode: 'for-you',
      userCountry,
      userLanguage,
      followingIds,
      savedPostIds,
      watchHistory,
    });
  }, [
    activeTab,
    catalogVideos,
    creatorVideos,
    currentPost,
    currentPostId,
    publisherId,
    followingIds,
    savedPostIds,
    userCountry,
    userLanguage,
    watchHistory,
  ]);

  const isLoading = activeTab === 'creator' ? isLoadingCreatorVideos && isLoadingCatalog : isLoadingCatalog;

  const tabs: Array<{ id: WatchSidebarTab; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'creator', label: `From ${publisherName}` },
    { id: 'related', label: 'Related' },
    { id: 'for-you', label: 'For you' },
  ];

  const emptyMessage =
    activeTab === 'creator'
      ? 'No other videos from this creator yet.'
      : activeTab === 'related'
      ? 'No related videos yet.'
      : activeTab === 'for-you'
      ? 'No recommendations yet.'
      : 'No other videos yet.';

  return (
    <aside className="w-full lg:w-[360px] xl:w-[400px] shrink-0 space-y-3">
      {/* 4 Filter Tabs */}
      <div
        role="tablist"
        aria-label="Video recommendations"
        className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChangeTab(tab.id)}
              title={tab.label}
              className={`h-8 px-3 rounded-[8px] text-[13px] font-medium whitespace-nowrap transition-colors shrink-0 max-w-[160px] truncate ${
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

      {isLoading ? (
        <div className="space-y-3" aria-hidden="true">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex gap-2.5">
              <div className="w-40 aspect-video rounded-[8px] bg-[#f2f2f2] animate-pulse shrink-0" />
              <div className="flex-1 space-y-2 py-0.5">
                <div className="h-3.5 w-full rounded bg-[#f2f2f2] animate-pulse" />
                <div className="h-3.5 w-3/4 rounded bg-[#f2f2f2] animate-pulse" />
                <div className="h-3 w-1/2 rounded bg-[#f2f2f2] animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      ) : displayedVideos.length === 0 ? (
        <p className="text-[13px] text-[#606060] py-4 px-3.5 rounded-[12px] bg-[#f8f8f8]">
          {emptyMessage}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {displayedVideos.map((item) => (
            <CreatorVideoCard
              key={item.id}
              post={item}
              onSelect={onSelectPost}
            />
          ))}
        </div>
      )}
    </aside>
  );
};

