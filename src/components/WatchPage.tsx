import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  ArrowLeft,
  Film,
  Loader2,
  LogIn,
  MessageSquare,
  Send,
} from 'lucide-react';
import { Comment, Post, User } from '../types';
import {
  db,
  dbAddComment,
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

  const [comments, setComments] = useState<Comment[]>([]);
  const [isLoadingComments, setIsLoadingComments] = useState(true);
  const [commentText, setCommentText] = useState('');
  const [isPostingComment, setIsPostingComment] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  useEffect(() => {
    setVideoError(false);
    setThumbFailed(false);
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
      <section className="w-full pt-14 min-h-screen lg:h-screen bg-white flex flex-col lg:flex-row">
        <div className="flex-1 min-w-0 aspect-video lg:aspect-auto lg:h-[calc(100vh-56px)] bg-[#111111] animate-pulse" />
        <div className="w-full lg:w-[300px] xl:w-[320px] shrink-0 lg:h-[calc(100vh-56px)] border-l border-[#0f0f0f]/10 bg-[#fafafa] animate-pulse" />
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

  const canPlayVideo = isPlayableUrl(post.videoUrl) && !videoError;
  const commentCount = Math.max(comments.length, post.commentCount || 0);

  return (
    <section className="w-full pt-14 min-h-screen lg:h-screen bg-white flex flex-col lg:flex-row lg:overflow-hidden">
      {/* Left Side: Edge-to-edge Video Player (sharp corners, fills remaining space) */}
      <div className="flex-1 min-w-0 w-full aspect-video lg:aspect-auto lg:h-[calc(100vh-56px)] bg-black rounded-none overflow-hidden flex items-center justify-center">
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

      {/* Right Side: Thin, Compact Comments Column */}
      <aside
        aria-label="Comments"
        className="w-full lg:w-[300px] xl:w-[320px] shrink-0 lg:h-[calc(100vh-56px)] flex flex-col bg-white border-t lg:border-t-0 lg:border-l border-[#0f0f0f]/10 rounded-none"
      >
        {/* Header */}
        <div className="px-3.5 py-2.5 border-b border-[#0f0f0f]/8 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4 text-[#0f0f0f]" />
            <h2 className="text-[13px] font-semibold text-[#0f0f0f]">Comments</h2>
          </div>
          <span className="text-xs font-medium text-[#606060] tabular-nums">
            {formatCompactCount(commentCount)}
          </span>
        </div>

        {/* Scrollable Comments List */}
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

        {/* Pinned Composer */}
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
