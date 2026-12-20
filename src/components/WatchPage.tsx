import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Check,
  Film,
  Heart,
  Loader2,
  LogIn,
  MessageSquare,
  Send,
  Share2,
} from 'lucide-react';
import { Comment, Post, User } from '../types';
import {
  db,
  dbAddComment,
  dbVote,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  formatFullExactDateTime,
  formatRealTimestamp,
  getTimestampEpoch,
} from '../lib/timeUtils';

interface WatchPageProps {
  postId: string;
  initialPost?: Post | null;
  currentUser: User | null;
  onBack: () => void;
  onTagClick: (tag: string) => void;
  onSignIn: () => Promise<void>;
  isSigningIn?: boolean;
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

export const WatchPage: React.FC<WatchPageProps> = ({
  postId,
  initialPost = null,
  currentUser,
  onBack,
  onTagClick,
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
  const [creatorAvatarFailed, setCreatorAvatarFailed] = useState(false);

  const [isLiked, setIsLiked] = useState(false);
  const [isLiking, setIsLiking] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [isDescExpanded, setIsDescExpanded] = useState(false);

  const [comments, setComments] = useState<Comment[]>([]);
  const [isLoadingComments, setIsLoadingComments] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  // Reset per-video UI state when postId changes
  useEffect(() => {
    setVideoError(false);
    setThumbFailed(false);
    setCreatorAvatarFailed(false);
    setCopiedLink(false);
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

  // Check current user's like state once per post/user
  useEffect(() => {
    let cancelled = false;
    if (!currentUser?.id || !postId) {
      setIsLiked(false);
      return;
    }

    async function loadUserVote() {
      try {
        const voteSnap = await getDoc(doc(db, 'votes', `${currentUser!.id}_${postId}`));
        if (cancelled) return;
        setIsLiked(voteSnap.exists() && voteSnap.data()?.vote === 'up');
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.GET,
          `votes/${currentUser!.id}_${postId}`
        );
      }
    }

    loadUserVote();
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, postId]);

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

  const handleToggleLike = async () => {
    if (!post) return;
    if (!currentUser) {
      await onSignIn();
      return;
    }
    if (isLiking) return;

    const prevLiked = isLiked;
    setIsLiked(!prevLiked);
    setIsLiking(true);

    try {
      await dbVote(currentUser.id, post.id, 'post', 'up');
    } catch (err) {
      setIsLiked(prevLiked);
      handleFirestoreError(err, OperationType.WRITE, `votes/${currentUser.id}_${post.id}`);
    } finally {
      setIsLiking(false);
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/watch/${postId}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard API unavailable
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

  const likeCount = useMemo(() => {
    if (!post || typeof post.score !== 'number') return 0;
    return Math.max(0, post.score);
  }, [post]);

  const hasLongDescription = (post?.content?.length || 0) > 320;
  const displayedDescription = useMemo(() => {
    const text = post?.content || '';
    if (!hasLongDescription || isDescExpanded) return text;
    return `${text.slice(0, 320).trimEnd()}...`;
  }, [post?.content, hasLongDescription, isDescExpanded]);

  if (isLoadingPost) {
    return (
      <section className="w-full pt-14 min-h-screen bg-white">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <div className="aspect-video w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
            <div className="h-6 w-2/3 rounded-[6px] bg-[#f2f2f2] animate-pulse" />
            <div className="h-10 w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
            <div className="h-28 w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
          </div>
          <div className="lg:col-span-4">
            <div className="h-[460px] rounded-[10px] bg-[#f2f2f2] animate-pulse" />
          </div>
        </div>
      </section>
    );
  }

  if (postNotFound || !post) {
    return (
      <section className="w-full pt-14 min-h-screen bg-white flex items-center justify-center px-4">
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

  const timestampSource = post.createdAt || post.timestamp;
  const canPlayVideo = isPlayableUrl(post.videoUrl) && !videoError;
  const commentCount = Math.max(comments.length, post.commentCount || 0);

  return (
    <section className="w-full pt-14 min-h-screen bg-white">
      <div className="max-w-[1680px] mx-auto px-4 sm:px-6 py-5 sm:py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Player, Title/Actions, Description */}
          <div className="lg:col-span-8 min-w-0">
            {/* Video Player */}
            <div className="relative aspect-video w-full rounded-[10px] overflow-hidden bg-black">
              {canPlayVideo ? (
                <video
                  key={post.videoUrl}
                  src={post.videoUrl}
                  poster={post.imageUrl || undefined}
                  controls
                  autoPlay
                  playsInline
                  onError={() => setVideoError(true)}
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <div className="relative w-full h-full flex items-center justify-center bg-[#111111]">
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
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-5 py-4">
                    <p className="text-xs sm:text-sm text-white/90">
                      This video stream isn&apos;t available right now.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Title */}
            <h1 className="mt-4 text-lg sm:text-[21px] font-semibold text-[#0f0f0f] leading-snug tracking-[-0.015em]">
              {post.title}
            </h1>

            {/* Creator + Interactive Elements */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/10 flex items-center justify-center">
                  {post.author?.avatar && !creatorAvatarFailed ? (
                    <img
                      src={post.author.avatar}
                      alt={post.author.username}
                      referrerPolicy="no-referrer"
                      onError={() => setCreatorAvatarFailed(true)}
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
                    <p className="text-xs text-[#606060] truncate">
                      {post.author.handle}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleLike}
                  disabled={isLiking}
                  aria-pressed={isLiked}
                  className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-[10px] text-sm font-medium transition-colors tabular-nums ${
                    isLiked
                      ? 'bg-[#ff235a]/10 text-[#ff235a] hover:bg-[#ff235a]/15'
                      : 'bg-[#f2f2f2] text-[#0f0f0f] hover:bg-[#e5e5e5]'
                  }`}
                >
                  <Heart
                    className={`w-4 h-4 ${isLiked ? 'fill-[#ff235a] text-[#ff235a]' : ''}`}
                  />
                  <span>{likeCount > 0 ? formatCompactCount(likeCount) : 'Like'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="inline-flex items-center gap-2 h-9 px-3.5 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-sm font-medium transition-colors"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-4 h-4 text-[#0f0f0f]" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-4 h-4" />
                      <span>Share</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Description Box */}
            <div className="mt-4 rounded-[10px] bg-[#f6f6f6] p-4">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] font-medium text-[#0f0f0f] tabular-nums">
                {typeof post.viewsCount === 'number' && post.viewsCount > 0 && (
                  <>
                    <span>{formatCompactCount(post.viewsCount)} views</span>
                    <span className="text-[#606060]" aria-hidden="true">·</span>
                  </>
                )}
                <time
                  dateTime={timestampSource}
                  title={formatFullExactDateTime(timestampSource)}
                  className="text-[#606060] font-normal"
                >
                  {formatRealTimestamp(timestampSource)}
                </time>
              </div>

              {displayedDescription ? (
                <p className="mt-2 text-sm leading-relaxed text-[#0f0f0f]/90 whitespace-pre-line break-words">
                  {displayedDescription}
                </p>
              ) : (
                <p className="mt-2 text-sm text-[#606060]">No description provided.</p>
              )}

              {hasLongDescription && (
                <button
                  type="button"
                  onClick={() => setIsDescExpanded((v) => !v)}
                  className="mt-2 text-[13px] font-semibold text-[#0f0f0f] hover:underline"
                >
                  {isDescExpanded ? 'Show less' : 'Show more'}
                </button>
              )}

              {Array.isArray(post.tags) && post.tags.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-x-2.5 gap-y-1">
                  {post.tags.map((tag) => {
                    const display = tag.startsWith('#') ? tag : `#${tag}`;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => onTagClick(display.replace(/^#/, ''))}
                        className="text-[13px] font-medium text-[#065fd4] hover:underline"
                      >
                        {display}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Comments */}
          <aside
            aria-label="Comments"
            className="lg:col-span-4 min-w-0 lg:sticky lg:top-[76px] flex flex-col rounded-[10px] border border-[#0f0f0f]/10 bg-white lg:max-h-[calc(100vh-96px)]"
          >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-[#0f0f0f]/8 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#0f0f0f]" />
                <h2 className="text-sm font-semibold text-[#0f0f0f]">Comments</h2>
              </div>
              <span className="text-xs font-medium text-[#606060] tabular-nums">
                {formatCompactCount(commentCount)}
              </span>
            </div>

            {/* Comments List */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 custom-scrollbar min-h-[200px]">
              {isLoadingComments ? (
                <div className="space-y-4" aria-hidden="true">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex items-start gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-[#f2f2f2] animate-pulse shrink-0" />
                      <div className="flex-1 space-y-1.5 pt-0.5">
                        <div className="h-3 w-24 rounded bg-[#f2f2f2] animate-pulse" />
                        <div className="h-3.5 w-11/12 rounded bg-[#f2f2f2] animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : comments.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm font-medium text-[#0f0f0f]">No comments yet</p>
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

            {/* Comment Composer */}
            <div className="p-3 border-t border-[#0f0f0f]/8 bg-white rounded-b-[10px] shrink-0">
              {currentUser ? (
                <form onSubmit={handleSubmitComment} className="space-y-2">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.username}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full object-cover ring-1 ring-black/10 shrink-0"
                    />
                    <div className="flex-1 flex items-center gap-2 rounded-[10px] bg-[#f4f4f4] px-3 h-10 focus-within:ring-1 focus-within:ring-[#0f0f0f]/30 transition-shadow">
                      <input
                        type="text"
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        disabled={isPostingComment}
                        placeholder="Add a comment..."
                        maxLength={2000}
                        className="w-full bg-transparent text-sm text-[#0f0f0f] placeholder-[#737373] focus:outline-none disabled:opacity-60"
                      />
                      <button
                        type="submit"
                        disabled={isPostingComment || !commentText.trim()}
                        aria-label="Post comment"
                        className="w-7 h-7 rounded-[8px] flex items-center justify-center text-[#0f0f0f] hover:bg-black/8 disabled:opacity-35 transition-colors shrink-0"
                      >
                        {isPostingComment ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                  {commentError && (
                    <p className="text-xs text-[#cc0000] pl-10">{commentError}</p>
                  )}
                </form>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="w-full h-10 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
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
          </aside>
        </div>
      </div>
    </section>
  );
};

const CommentItem: React.FC<{ comment: Comment }> = ({ comment }) => {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const timestampSource = comment.createdAt || comment.timestamp;

  return (
    <div className="flex items-start gap-2.5 min-w-0">
      <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 bg-[#e5e5e5] ring-1 ring-black/8 flex items-center justify-center">
        {comment.author?.avatar && !avatarFailed ? (
          <img
            src={comment.author.avatar}
            alt={comment.author.username}
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="text-[11px] font-semibold text-[#0f0f0f]/80">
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
        <p className="mt-0.5 text-sm leading-snug text-[#0f0f0f]/90 whitespace-pre-line break-words">
          {comment.content}
        </p>
      </div>
    </div>
  );
};
