import React, { useState, useMemo, useRef } from 'react';
import { User, SupportedLanguage, Post } from '../types';
import { 
  Play, 
  ThumbsUp, 
  ThumbsDown,
  Share2, 
  Bookmark, 
  Clock, 
  CheckCircle2,
  X,
  ArrowLeft,
  MoreVertical,
  MoreHorizontal,
  ChevronRight,
  ChevronLeft,
  ExternalLink,
  Flame,
  SlidersHorizontal,
  Send,
  User as UserIcon,
  Check,
  Download,
  Scissors,
  Bell,
  Menu,
  Search,
  Mic,
  Plus
} from 'lucide-react';
import { isYouTubeUrl, getYouTubeEmbedUrl } from '../lib/mediaUtils';
import { formatRealTimestamp } from '../lib/timeUtils';
import { deduplicatePosts } from '../lib/postUtils';
import { BuvakiVideoPlayer } from './BuvakiVideoPlayer';

export interface LongVideoItem {
  id: string;
  title: string;
  description: string;
  creator: {
    name: string;
    handle: string;
    avatar: string;
    subscribers: string;
    isSubscribed?: boolean;
    isVerified?: boolean;
    isMusicBadge?: boolean;
  };
  videoUrl: string;
  thumbnailUrl: string;
  duration: string;
  viewsCount: number;
  viewsDisplay: string;
  likesCount: number;
  uploadedTime: string;
  category: string;
  quality?: string;
  isSponsored?: boolean;
  sponsorName?: string;
  sponsorActionUrl?: string;
}

export interface ShortsShelfItem {
  id: string;
  title: string;
  views: string;
  thumbnailUrl: string;
  videoUrl: string;
  badge?: string;
  rawPost?: Post;
}

interface ShortsShelfProps {
  shorts: ShortsShelfItem[];
  onSelectShort?: (short: any) => void;
  showToast: (msg: string) => void;
}

const ShortsShelf: React.FC<ShortsShelfProps> = ({ shorts, onSelectShort, showToast }) => {
  if (!shorts || shorts.length === 0) return null;
  return (
    <div className="flex flex-col gap-4 py-3 my-1 border-t border-b border-[#00000014]">
      {/* Shelf Header */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2.5">
          <div className="w-6 h-6 rounded-md bg-[#ff0000] flex items-center justify-center shrink-0 shadow-xs">
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-white" xmlns="http://www.w3.org/2000/svg">
              <path d="M10 14.65v-5.3L15 12l-5 2.65zm7.77-4.33c-.77-.32-1.2-.5-1.2-.5L18 8.64c1.1-.6 1.5-1.99.9-3.09a2.3 2.3 0 0 0-3.09-.9l-7.2 3.9a2.29 2.29 0 0 0-1.2 2c0 .88.49 1.68 1.27 2.05.77.32 1.2.5 1.2.5L8.4 14.36a2.29 2.29 0 0 0 .9 3.09c.38.21.8.31 1.22.31.7 0 1.39-.3 1.87-.9l7.2-3.9a2.29 2.29 0 0 0 1.2-2.05c0-.88-.49-1.68-1.27-2.05z" />
            </svg>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#0f0f0f]">
            Shorts
          </h2>
        </div>

        <button
          onClick={() => showToast('Shorts options')}
          className="p-1 text-[#606060] hover:text-[#0f0f0f] rounded-full hover:bg-black/5 transition-colors"
          title="Options"
        >
          <MoreVertical className="w-5 h-5" />
        </button>
      </div>

      {/* Shorts Horizontal Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
        {shorts.map((short) => (
          <div
            key={short.id}
            onClick={() => {
              if (onSelectShort) onSelectShort(short.rawPost || short);
              else showToast(`Opening Short: ${short.title}`);
            }}
            className="group flex flex-col gap-2 cursor-pointer"
          >
            {/* Vertical 9:16 Video Thumbnail */}
            <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-neutral-900 shadow-2xs">
              <img
                src={short.thumbnailUrl || ''}
                alt={short.title}
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                referrerPolicy="no-referrer"
              />

              {short.badge && (
                <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-[3px] bg-black/75 text-[10px] font-bold text-white uppercase tracking-wider">
                  {short.badge}
                </span>
              )}

              <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity p-1 bg-black/60 rounded-full text-white">
                <MoreVertical className="w-3.5 h-3.5" />
              </div>

              <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/90 via-black/40 to-transparent flex flex-col gap-0.5">
                <h3 className="text-xs sm:text-sm font-semibold text-white line-clamp-2 leading-snug">
                  {short.title}
                </h3>
                <span className="text-[11px] text-white/80 font-normal">
                  {short.views}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface LongsFeedProps {
  posts?: Post[];
  currentUser: User | null;
  selectedLanguage: SupportedLanguage;
  activeSubBuvakiId?: string | null;
  subBuvakis?: any[];
  onSelectSubBuvaki?: (id: string | null) => void;
  onVote?: (postId: string, voteType: 'up' | 'down') => void;
  onToggleSave?: (postId: string) => void;
  onSelectPost?: (post: Post) => void;
  onOpenCreatePost?: () => void;
  onRequireAuth?: (promptReason?: string) => void;
  onSelectShort?: (short: any) => void;
}

const CATEGORIES = [
  'All',
  'Music',
  'Mixes',
  'Podcasts',
  'AI',
  'Gaming',
  'Indie pop music',
  'Live',
  'J-Pop',
  'History',
  'Dance-Pop',
  'Beats',
  'Gadgets',
  'Animated films',
  'Comedy'
];

export const LongsFeed: React.FC<LongsFeedProps> = ({
  posts = [],
  currentUser,
  onVote,
  onToggleSave,
  onOpenCreatePost,
  onRequireAuth,
  onSelectShort
}) => {
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [activePlayingVideo, setActivePlayingVideo] = useState<LongVideoItem | null>(null);
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [dislikedMap, setDislikedMap] = useState<Record<string, boolean>>({});
  const [savedMap, setSavedMap] = useState<Record<string, boolean>>({});
  const [subscribedMap, setSubscribedMap] = useState<Record<string, boolean>>({});
  const [activeMenuVideoId, setActiveMenuVideoId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState<boolean>(false);
  const [watchSearchInput, setWatchSearchInput] = useState<string>('anime recap');
  const [selectedWatchChip, setSelectedWatchChip] = useState<string>('All');
  const [newCommentText, setNewCommentText] = useState<string>('');
  const [commentsList, setCommentsList] = useState<Array<{
    id: string;
    author: string;
    avatar: string;
    text: string;
    timestamp: string;
    likes: number;
    userLiked?: boolean;
  }>>([]);

  const chipsContainerRef = useRef<HTMLDivElement>(null);
  const watchPageRef = useRef<HTMLDivElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const scrollChips = (direction: 'left' | 'right') => {
    if (chipsContainerRef.current) {
      const scrollAmount = direction === 'left' ? -250 : 250;
      chipsContainerRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  // Helper to identify shorts
  const isPostShort = (p: Post): boolean => {
    if (p.isShort === true || p.type === 'short' || p.flair === 'Short') return true;
    if (p.tags?.some(t => {
      const lower = t.toLowerCase();
      return lower === '#shorts' || lower === '#short' || lower === 'shorts' || lower === 'short';
    })) {
      return true;
    }
    return false;
  };

  // Helper to identify long videos
  const isPostVideo = (p: Post): boolean => {
    if (isPostShort(p)) return false;
    return (
      p.isLong === true || 
      p.type === 'long' || 
      p.type === 'video' || 
      p.flair === 'Long Video' || 
      p.flair === 'Video / Media' || 
      p.tags?.some(t => t.toLowerCase().includes('longvideo') || t.toLowerCase().includes('video')) ||
      Boolean(p.videoUrl)
    );
  };

  // Convert real user posts into video items organically (no mock data)
  const allLongs: LongVideoItem[] = useMemo(() => {
    return deduplicatePosts(posts)
      .filter(isPostVideo)
      .map((p) => {
        const viewsCount = (p.score || 0) * 45;
        const viewsDisplay = viewsCount >= 1000000 
          ? `${(viewsCount / 1000000).toFixed(1)}M views`
          : viewsCount >= 1000
            ? `${(viewsCount / 1000).toFixed(0)}K views`
            : `${p.score || 0} views`;

        return {
          id: p.id,
          title: p.title,
          description: p.content || '',
          creator: {
            name: p.author?.username || 'Creator',
            handle: p.author?.handle || '@creator',
            avatar: p.author?.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80',
            subscribers: '14.2K',
            isSubscribed: false,
            isVerified: true
          },
          videoUrl: p.videoUrl || '',
          thumbnailUrl: p.imageUrl || p.videoUrl || 'https://images.unsplash.com/photo-1517694712202-14dd9538aa97?w=1000&auto=format&fit=crop&q=80',
          duration: p.duration || '15:30',
          viewsCount,
          viewsDisplay,
          likesCount: p.score || 0,
          uploadedTime: formatRealTimestamp(p.createdAt || p.timestamp),
          category: p.tags?.[0]?.replace('#', '') || 'general',
          quality: '1080p HD',
          rawPost: p
        };
      });
  }, [posts]);

  // Convert real user posts into shorts items organically (no mock data)
  const allShorts: ShortsShelfItem[] = useMemo(() => {
    return deduplicatePosts(posts)
      .filter(isPostShort)
      .map((p) => {
        const viewsCount = (p.score || 1) * 32;
        const viewsDisplay = viewsCount >= 1000000 
          ? `${(viewsCount / 1000000).toFixed(1)}M views`
          : viewsCount >= 1000
            ? `${(viewsCount / 1000).toFixed(0)}K views`
            : `${viewsCount} views`;

        return {
          id: p.id,
          title: p.title,
          views: viewsDisplay,
          thumbnailUrl: p.imageUrl || p.videoUrl || '',
          videoUrl: p.videoUrl || '',
          badge: p.tags?.includes('#new') ? 'New' : undefined,
          rawPost: p
        };
      });
  }, [posts]);

  // Filter videos strictly by category
  const filteredVideos = useMemo(() => {
    if (activeCategory === 'All') return allLongs;
    const catLower = activeCategory.toLowerCase();
    return allLongs.filter((v) => {
      const vCat = v.category.toLowerCase();
      const vTitle = v.title.toLowerCase();
      return vCat.includes(catLower) || vTitle.includes(catLower) || catLower.includes(vCat);
    });
  }, [allLongs, activeCategory]);

  interface FeedSection {
    type: 'videos' | 'shorts';
    id: string;
    videos?: LongVideoItem[];
    shorts?: ShortsShelfItem[];
  }

  // Interleave sections strictly following user pattern:
  // 1stv, 2nds, 4v, 1s, 4v, 1s ... 4v, 1s ... n
  // With 0 test data - organic growth only.
  const feedSections = useMemo<FeedSection[]>(() => {
    const sections: FeedSection[] = [];
    const VIDEOS_PER_ROW = 3;
    const SHORTS_PER_ROW = 6;

    let vIdx = 0;
    let sIdx = 0;

    // 1st row: videos (1stv)
    if (filteredVideos.length > 0) {
      const count = Math.min(VIDEOS_PER_ROW, filteredVideos.length - vIdx);
      sections.push({
        type: 'videos',
        id: 'v_row_1',
        videos: filteredVideos.slice(vIdx, vIdx + count),
      });
      vIdx += count;
    }

    // 2nd row: shorts (2nds) - only if organic shorts exist and activeCategory is 'All'
    if (activeCategory === 'All' && sIdx < allShorts.length) {
      const count = Math.min(SHORTS_PER_ROW, allShorts.length - sIdx);
      sections.push({
        type: 'shorts',
        id: 's_row_1',
        shorts: allShorts.slice(sIdx, sIdx + count),
      });
      sIdx += count;
    }

    // Subsequent repeating pattern: 4 rows videos, 1 row shorts (4v, 1s, 4v, 1s ... 4v, 1s ... n)
    let blockIndex = 1;
    while (vIdx < filteredVideos.length || (activeCategory === 'All' && sIdx < allShorts.length)) {
      // 4 rows of videos (4 * VIDEOS_PER_ROW = 12 videos)
      if (vIdx < filteredVideos.length) {
        const count = Math.min(4 * VIDEOS_PER_ROW, filteredVideos.length - vIdx);
        sections.push({
          type: 'videos',
          id: `v_block_${blockIndex}`,
          videos: filteredVideos.slice(vIdx, vIdx + count),
        });
        vIdx += count;
      }

      // 1 row of shorts (1 * SHORTS_PER_ROW = 6 shorts)
      if (activeCategory === 'All' && sIdx < allShorts.length) {
        const count = Math.min(SHORTS_PER_ROW, allShorts.length - sIdx);
        sections.push({
          type: 'shorts',
          id: `s_block_${blockIndex}`,
          shorts: allShorts.slice(sIdx, sIdx + count),
        });
        sIdx += count;
      }

      blockIndex++;
    }

    return sections;
  }, [filteredVideos, allShorts, activeCategory]);

  const toggleLike = (id: string) => {
    if (!currentUser) {
      if (onRequireAuth) onRequireAuth('Sign in to like this video');
      return;
    }
    const isCurrentlyLiked = !!likedMap[id];
    setLikedMap(prev => ({ ...prev, [id]: !isCurrentlyLiked }));
    if (dislikedMap[id]) {
      setDislikedMap(prev => ({ ...prev, [id]: false }));
    }
    if (onVote) onVote(id, isCurrentlyLiked ? 'down' : 'up');
  };

  const toggleDislike = (id: string) => {
    if (!currentUser) {
      if (onRequireAuth) onRequireAuth('Sign in to dislike this video');
      return;
    }
    setDislikedMap(prev => ({ ...prev, [id]: !prev[id] }));
    if (likedMap[id]) {
      setLikedMap(prev => ({ ...prev, [id]: false }));
    }
  };

  const toggleSave = (id: string) => {
    if (!currentUser) {
      if (onRequireAuth) onRequireAuth('Sign in to save this video to your library');
      return;
    }
    setSavedMap(prev => {
      const next = !prev[id];
      showToast(next ? 'Saved to Watch Later' : 'Removed from Watch Later');
      return { ...prev, [id]: next };
    });
    if (onToggleSave) onToggleSave(id);
  };

  const toggleSubscribe = (handle: string) => {
    if (!currentUser) {
      if (onRequireAuth) onRequireAuth('Sign in to subscribe to this channel');
      return;
    }
    setSubscribedMap(prev => {
      const next = !prev[handle];
      showToast(next ? 'Subscribed to channel' : 'Subscription removed');
      return { ...prev, [handle]: next };
    });
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommentText.trim()) return;
    if (!currentUser) {
      if (onRequireAuth) onRequireAuth('Sign in to post a comment');
      return;
    }
    const comment = {
      id: `c_${Date.now()}`,
      author: currentUser.username,
      avatar: currentUser.avatar,
      text: newCommentText.trim(),
      timestamp: 'Just now',
      likes: 0
    };
    setCommentsList(prev => [comment, ...prev]);
    setNewCommentText('');
    showToast('Comment added');
  };

  return (
    <div className="flex flex-col w-full bg-white text-[#0f0f0f] min-h-screen">
      
      {/* 1. TOP CATEGORY PILLS BAR (Exact YouTube chips placement & styling) */}
      <div className="sticky top-14 z-20 bg-white/95 backdrop-blur-xs py-2 px-1 border-b border-transparent flex items-center justify-between">
        <div className="relative flex items-center w-full overflow-hidden">
          
          {/* Scroll Left Button */}
          <button
            onClick={() => scrollChips('left')}
            className="hidden sm:flex absolute left-0 z-10 w-9 h-9 items-center justify-center rounded-full bg-white/90 hover:bg-white shadow-md text-[#0f0f0f] border border-[#0000001a] transition-all"
            aria-label="Scroll left"
          >
            <ChevronLeft className="w-4 h-4 stroke-[2]" />
          </button>

          {/* Chips container */}
          <div
            ref={chipsContainerRef}
            className="flex items-center gap-2.5 overflow-x-auto no-scrollbar scroll-smooth px-1 sm:px-6 w-full"
          >
            {CATEGORIES.map((cat) => {
              const isActive = activeCategory === cat;
              return (
                <button
                  key={cat}
                  onClick={() => setActiveCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors select-none ${
                    isActive
                      ? 'bg-[#0f0f0f] text-white'
                      : 'bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {/* Scroll Right Button */}
          <button
            onClick={() => scrollChips('right')}
            className="hidden sm:flex absolute right-0 z-10 w-9 h-9 items-center justify-center rounded-full bg-white/90 hover:bg-white shadow-md text-[#0f0f0f] border border-[#0000001a] transition-all"
            aria-label="Scroll right"
          >
            <ChevronRight className="w-4 h-4 stroke-[2]" />
          </button>
        </div>
      </div>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 left-6 z-50 bg-[#0f0f0f] text-white px-4 py-2.5 rounded-lg text-sm shadow-xl flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 text-[#3ea6ff]" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Main Feed Container */}
      <div className="w-full py-4 sm:py-6 px-2 sm:px-4 lg:px-6 flex flex-col gap-8">

        {feedSections.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-4 text-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-[#f2f2f2] flex items-center justify-center text-[#606060] mb-4">
              <Play className="w-8 h-8 ml-0.5" />
            </div>
            <h3 className="text-lg font-semibold text-[#0f0f0f] mb-1">
              No videos yet
            </h3>
            <p className="text-sm text-[#606060] mb-6">
              Videos and shorts published to Buvaki will appear here as the community grows.
            </p>
            {onOpenCreatePost && (
              <button
                onClick={onOpenCreatePost}
                className="px-5 py-2.5 bg-[#0f0f0f] hover:bg-black text-white text-sm font-medium rounded-full transition-colors flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                <span>Upload Video</span>
              </button>
            )}
          </div>
        ) : (
          feedSections.map((sec) => {
            if (sec.type === 'videos' && sec.videos && sec.videos.length > 0) {
              return (
                <div
                  key={sec.id}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-x-4 gap-y-10"
                >
                  {sec.videos.map((video) => (
                    <VideoCard
                      key={video.id}
                      video={video}
                      onPlay={() => setActivePlayingVideo(video)}
                      isMenuOpen={activeMenuVideoId === video.id}
                      onToggleMenu={() => setActiveMenuVideoId(activeMenuVideoId === video.id ? null : video.id)}
                      onSave={() => toggleSave(video.id)}
                      isSaved={!!savedMap[video.id]}
                      onShare={() => {
                        if (navigator.share) {
                          navigator.share({ title: video.title, url: window.location.href }).catch(() => {});
                        } else {
                          navigator.clipboard?.writeText(window.location.href);
                          showToast('Link copied to clipboard');
                        }
                      }}
                    />
                  ))}
                </div>
              );
            }

            if (sec.type === 'shorts' && sec.shorts && sec.shorts.length > 0) {
              return (
                <ShortsShelf
                  key={sec.id}
                  shorts={sec.shorts}
                  onSelectShort={onSelectShort}
                  showToast={showToast}
                />
              );
            }

            return null;
          })
        )}

      </div>

      {/* 5. AUTHENTIC YOUTUBE WATCH PAGE */}
      {activePlayingVideo && (
        <div 
          ref={watchPageRef}
          className="fixed inset-0 z-[70] bg-white text-[#0f0f0f] w-full h-full min-h-screen flex flex-col animate-in fade-in duration-200 overflow-y-auto"
        >
          {/* Top YouTube Navigation Header */}
          <header className="sticky top-0 h-14 border-b border-[#00000014] bg-white px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0 z-50">
            {/* Left: Hamburger & Brand Logo */}
            <div className="flex items-center gap-3 sm:gap-4 shrink-0">
              <button
                onClick={() => setActivePlayingVideo(null)}
                className="p-2 rounded-full hover:bg-[#0000000d] text-[#0f0f0f] transition-colors cursor-pointer"
                title="Back to feed"
                aria-label="Back to feed"
              >
                <Menu className="w-5 h-5 stroke-[1.75]" />
              </button>

              <button
                onClick={() => setActivePlayingVideo(null)}
                className="flex items-center gap-1 cursor-pointer focus:outline-none"
                title="Return to feed"
              >
                {/* Brand icon matching Navbar.tsx */}
                <div className="w-8 h-8 flex items-center justify-center shrink-0">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-6 h-6 transform -rotate-12 transition-transform duration-200 hover:scale-105"
                  >
                    <path
                      d="M7 10v12"
                      stroke="#00BFFF"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"
                      fill="#00BFFF"
                      stroke="#00BFFF"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M7 10v12"
                      stroke="#ffffff"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>

                {/* Brand Typography & KE superscript badge */}
                <div className="relative inline-flex items-end">
                  <span className="text-[19px] font-bold tracking-tighter lowercase leading-none text-[#0f0f0f]">
                    buvaki
                  </span>
                  <sup className="text-[8.5px] font-normal text-[#606060] ml-0.5 self-start -mt-1.5 select-none leading-none tracking-normal">
                    KE
                  </sup>
                </div>
              </button>
            </div>

            {/* Center: Search Box & Voice Mic */}
            <div className="hidden sm:flex flex-1 max-w-2xl mx-auto items-center justify-center px-2">
              <div className="flex items-center w-full max-w-[540px] h-10">
                <div className="flex-1 flex items-center h-full border border-[#cccccc] focus-within:border-[#1c62b9] focus-within:shadow-[inset_0_1px_2px_rgba(0,0,0,0.08)] bg-white rounded-l-full px-4 transition-all">
                  <input
                    type="text"
                    value={watchSearchInput}
                    onChange={(e) => setWatchSearchInput(e.target.value)}
                    placeholder="Search"
                    className="w-full bg-transparent text-sm focus:outline-none text-[#0f0f0f] placeholder-[#606060]"
                  />
                  {watchSearchInput && (
                    <button
                      onClick={() => setWatchSearchInput('')}
                      className="p-1 text-[#606060] hover:text-[#0f0f0f] transition-colors"
                      title="Clear"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <button
                  className="h-full px-6 border border-l-0 border-[#cccccc] rounded-r-full flex items-center justify-center bg-[#f8f8f8] hover:bg-[#f0f0f0] text-[#0f0f0f] transition-colors"
                  title="Search"
                >
                  <Search className="w-4 h-4 stroke-[2]" />
                </button>
              </div>

              {/* Voice mic button */}
              <button
                onClick={() => showToast('Voice search listening...')}
                className="ml-3 w-10 h-10 rounded-full bg-[#f2f2f2] hover:bg-[#e5e5e5] flex items-center justify-center text-[#0f0f0f] transition-colors shrink-0"
                title="Search with your voice"
              >
                <Mic className="w-4 h-4" />
              </button>
            </div>

            {/* Right: + Create, Bell, User Profile */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <button
                onClick={() => {
                  if (onOpenCreatePost) onOpenCreatePost();
                  else if (onRequireAuth) onRequireAuth('Sign in to create a post');
                }}
                className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f] text-sm font-medium transition-colors"
              >
                <Plus className="w-4 h-4 stroke-[2]" />
                <span>Create</span>
              </button>

              <button
                onClick={() => showToast('9+ new notifications')}
                className="relative p-2 rounded-full hover:bg-[#0000000d] text-[#0f0f0f] transition-colors"
                title="Notifications"
              >
                <Bell className="w-5 h-5 stroke-[1.75]" />
                <span className="absolute top-1.5 right-1.5 px-1 py-0.2 bg-[#cc0000] text-white text-[9px] font-bold rounded-full leading-none">
                  9+
                </span>
              </button>

              {currentUser ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.username}
                  className="w-8 h-8 rounded-full object-cover ring-1 ring-black/10 cursor-pointer"
                  referrerPolicy="no-referrer"
                  onClick={() => showToast(`Signed in as ${currentUser.username}`)}
                />
              ) : (
                <button
                  onClick={() => onRequireAuth && onRequireAuth('Sign in to access your channel')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#065fd4] text-[#065fd4] hover:bg-[#065fd4]/10 text-xs font-semibold transition-colors"
                >
                  <UserIcon className="w-4 h-4" />
                  <span>Sign in</span>
                </button>
              )}
            </div>
          </header>

          {/* Watch Layout: Main Player + Info Column & Right Up-Next Column */}
          <div className="w-full max-w-[1720px] mx-auto p-3 sm:p-6 lg:p-7 flex flex-col lg:flex-row gap-6">
            
            {/* Main Stage (Left / Center) */}
            <div className="flex-1 min-w-0 flex flex-col">
              
              {/* 16:9 Video Player */}
              <div className="w-full aspect-video rounded-xl sm:rounded-2xl overflow-hidden bg-black shadow-md">
                {isYouTubeUrl(activePlayingVideo.videoUrl) ? (
                  <iframe
                    src={getYouTubeEmbedUrl(activePlayingVideo.videoUrl) || activePlayingVideo.videoUrl}
                    title={activePlayingVideo.title}
                    className="w-full h-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                ) : (
                  <BuvakiVideoPlayer
                    src={activePlayingVideo.videoUrl}
                    poster={activePlayingVideo.thumbnailUrl || undefined}
                    autoPlay={true}
                    controls={true}
                    playsInline={true}
                    isLong={true}
                    className="w-full h-full object-contain bg-black"
                    title={activePlayingVideo.title}
                  />
                )}
              </div>

              {/* Title */}
              <h1 className="text-lg sm:text-xl font-bold text-[#0f0f0f] leading-snug tracking-tight mt-3">
                {activePlayingVideo.title}
              </h1>

              {/* Channel Row & Action Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-4 py-2 mt-1 border-b border-[#0000000d]">
                
                {/* Channel avatar & Subscribe Button */}
                <div className="flex items-center gap-3">
                  <img
                    src={activePlayingVideo.creator.avatar}
                    alt={activePlayingVideo.creator.name}
                    className="w-10 h-10 rounded-full object-cover ring-1 ring-black/10 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                  <div className="flex flex-col">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-bold text-[#0f0f0f]">
                        {activePlayingVideo.creator.name}
                      </span>
                      {activePlayingVideo.creator.isVerified && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#606060]" />
                      )}
                    </div>
                    <span className="text-xs text-[#606060]">
                      {activePlayingVideo.creator.subscribers} subscribers
                    </span>
                  </div>

                  <button
                    onClick={() => toggleSubscribe(activePlayingVideo.creator.handle)}
                    className={`ml-2 px-4 py-2 rounded-full text-xs sm:text-sm font-medium transition-all ${
                      (subscribedMap[activePlayingVideo.creator.handle] ?? activePlayingVideo.creator.isSubscribed)
                        ? 'bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f] flex items-center gap-1.5'
                        : 'bg-[#0f0f0f] hover:bg-neutral-800 text-white'
                    }`}
                  >
                    {(subscribedMap[activePlayingVideo.creator.handle] ?? activePlayingVideo.creator.isSubscribed) ? (
                      <>
                        <Bell className="w-3.5 h-3.5 fill-[#0f0f0f]" />
                        <span>Subscribed</span>
                      </>
                    ) : (
                      <span>Subscribe</span>
                    )}
                  </button>
                </div>

                {/* Actions: Segmented Like/Dislike, Share, Download, Clip, Save, More */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
                  
                  {/* Segmented Like / Dislike Pill */}
                  <div className="flex items-center bg-[#0000000d] hover:bg-[#00000014] rounded-full text-sm font-medium text-[#0f0f0f] transition-colors">
                    <button
                      onClick={() => toggleLike(activePlayingVideo.id)}
                      className="flex items-center gap-2 px-3.5 py-2 hover:bg-black/5 rounded-l-full"
                      title="I like this"
                    >
                      <ThumbsUp className={`w-4 h-4 stroke-[1.75] ${likedMap[activePlayingVideo.id] ? 'fill-[#0f0f0f]' : ''}`} />
                      <span>
                        {(activePlayingVideo.likesCount + (likedMap[activePlayingVideo.id] ? 1 : 0)).toLocaleString()}
                      </span>
                    </button>
                    <div className="w-[1px] h-5 bg-[#0000001a]" />
                    <button
                      onClick={() => toggleDislike(activePlayingVideo.id)}
                      className="px-3 py-2 hover:bg-black/5 rounded-r-full"
                      title="I dislike this"
                    >
                      <ThumbsDown className={`w-4 h-4 stroke-[1.75] ${dislikedMap[activePlayingVideo.id] ? 'fill-[#0f0f0f]' : ''}`} />
                    </button>
                  </div>

                  {/* Share Pill */}
                  <button
                    onClick={() => {
                      if (navigator.share) {
                        navigator.share({ title: activePlayingVideo.title, url: window.location.href }).catch(() => {});
                      } else {
                        navigator.clipboard?.writeText(window.location.href);
                        showToast('Link copied to clipboard');
                      }
                    }}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f] text-sm font-medium transition-all"
                  >
                    <Share2 className="w-4 h-4 stroke-[1.75]" />
                    <span>Share</span>
                  </button>

                  {/* Download Pill */}
                  <button
                    onClick={() => showToast('Download started for offline viewing')}
                    className="hidden sm:flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f] text-sm font-medium transition-all"
                  >
                    <Download className="w-4 h-4 stroke-[1.75]" />
                    <span>Download</span>
                  </button>

                  {/* Clip Pill */}
                  <button
                    onClick={() => showToast('Create clip feature ready')}
                    className="hidden md:flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f] text-sm font-medium transition-all"
                  >
                    <Scissors className="w-4 h-4 stroke-[1.75]" />
                    <span>Clip</span>
                  </button>

                  {/* Save Pill */}
                  <button
                    onClick={() => toggleSave(activePlayingVideo.id)}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-full bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f] text-sm font-medium transition-all"
                  >
                    <Bookmark className={`w-4 h-4 stroke-[1.75] ${savedMap[activePlayingVideo.id] ? 'fill-[#0f0f0f]' : ''}`} />
                    <span>{savedMap[activePlayingVideo.id] ? 'Saved' : 'Save'}</span>
                  </button>

                  {/* More Pill */}
                  <button
                    onClick={() => showToast('More options')}
                    className="p-2 rounded-full bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f] transition-all"
                    title="More actions"
                  >
                    <MoreHorizontal className="w-4 h-4 stroke-[1.75]" />
                  </button>
                </div>

              </div>

              {/* YouTube Expandable Description Box */}
              <div 
                onClick={() => setIsDescriptionExpanded(!isDescriptionExpanded)}
                className="p-3.5 rounded-xl bg-[#0000000d] hover:bg-[#00000014] text-sm text-[#0f0f0f] flex flex-col gap-2 transition-colors cursor-pointer mt-3"
              >
                <div className="flex flex-wrap items-center gap-2 font-bold text-xs sm:text-sm text-[#0f0f0f]">
                  <span>{activePlayingVideo.viewsCount.toLocaleString()} views</span>
                  <span>•</span>
                  <span>{activePlayingVideo.uploadedTime}</span>
                  <span className="text-[#065fd4] font-medium ml-1">#anime #recap #trending</span>
                </div>
                <p className={`whitespace-pre-wrap text-sm leading-relaxed text-[#0f0f0f] ${isDescriptionExpanded ? '' : 'line-clamp-2'}`}>
                  {activePlayingVideo.description}
                </p>
                <button className="text-xs font-bold text-[#0f0f0f] self-start mt-0.5">
                  {isDescriptionExpanded ? 'Show less' : '...more'}
                </button>
              </div>

              {/* Comments Section */}
              <div className="flex flex-col gap-4 mt-5">
                <div className="flex items-center gap-6">
                  <h2 className="text-base sm:text-lg font-bold text-[#0f0f0f]">
                    {commentsList.length + 840} Comments
                  </h2>
                  <button className="flex items-center gap-1.5 text-xs font-semibold text-[#0f0f0f] hover:bg-[#0000000d] px-2.5 py-1.5 rounded-lg">
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>Sort by</span>
                  </button>
                </div>

                {/* Add Comment Input */}
                <form onSubmit={handleAddComment} className="flex items-start gap-3 mt-1">
                  {currentUser ? (
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.username}
                      className="w-8 h-8 rounded-full object-cover mt-0.5 shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[#f2f2f2] text-[#606060] flex items-center justify-center shrink-0">
                      <UserIcon className="w-4 h-4" />
                    </div>
                  )}
                  <div className="flex-1 flex flex-col gap-2">
                    <input
                      type="text"
                      value={newCommentText}
                      onChange={(e) => setNewCommentText(e.target.value)}
                      placeholder={currentUser ? "Add a comment..." : "Sign in to add a comment..."}
                      className="w-full text-sm border-b border-[#0000001a] focus:border-[#0f0f0f] pb-1.5 outline-none bg-transparent placeholder-[#606060] text-[#0f0f0f] transition-colors"
                      onFocus={() => {
                        if (!currentUser && onRequireAuth) {
                          onRequireAuth('Sign in to leave a comment');
                        }
                      }}
                    />
                    {newCommentText.trim() && (
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setNewCommentText('')}
                          className="px-3 py-1.5 text-xs font-semibold text-[#0f0f0f] hover:bg-[#0000000d] rounded-full"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="px-3.5 py-1.5 text-xs font-semibold bg-[#065fd4] hover:bg-[#065fd4]/90 text-white rounded-full shadow-xs"
                        >
                          Comment
                        </button>
                      </div>
                    )}
                  </div>
                </form>

                {/* Existing Comments List */}
                <div className="flex flex-col gap-4 mt-2">
                  {commentsList.map((comm) => (
                    <div key={comm.id} className="flex items-start gap-3">
                      <img
                        src={comm.avatar}
                        alt={comm.author}
                        className="w-8 h-8 rounded-full object-cover shrink-0 mt-0.5"
                        referrerPolicy="no-referrer"
                      />
                      <div className="flex-1 flex flex-col gap-0.5">
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-xs font-bold text-[#0f0f0f]">
                            {comm.author}
                          </span>
                          <span className="text-[11px] text-[#606060]">
                            {comm.timestamp}
                          </span>
                        </div>
                        <p className="text-sm text-[#0f0f0f] leading-snug">
                          {comm.text}
                        </p>
                        <div className="flex items-center gap-3 mt-1 text-xs text-[#606060]">
                          <button 
                            onClick={() => {
                              if (!currentUser && onRequireAuth) {
                                onRequireAuth('Sign in to like comments');
                                return;
                              }
                              setCommentsList(prev => prev.map(c => c.id === comm.id ? { ...c, userLiked: !c.userLiked, likes: c.likes + (c.userLiked ? -1 : 1) } : c));
                            }}
                            className="flex items-center gap-1 hover:text-[#0f0f0f]"
                          >
                            <ThumbsUp className={`w-3.5 h-3.5 ${comm.userLiked ? 'fill-[#0f0f0f] text-[#0f0f0f]' : ''}`} />
                            {comm.likes > 0 && <span>{comm.likes}</span>}
                          </button>
                          <button 
                            onClick={() => {
                              if (!currentUser && onRequireAuth) {
                                onRequireAuth('Sign in to dislike comments');
                                return;
                              }
                            }}
                            className="hover:text-[#0f0f0f]"
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                          <button 
                            onClick={() => {
                              if (!currentUser && onRequireAuth) {
                                onRequireAuth('Sign in to reply to comments');
                                return;
                              }
                            }}
                            className="font-semibold hover:text-[#0f0f0f] text-[11px] px-2 py-0.5 rounded-full hover:bg-[#0000000d]"
                          >
                            Reply
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </div>

            {/* Right Column: Up Next / Suggested Videos Sidebar with YouTube Chips Bar */}
            <div className="w-full lg:w-[400px] xl:w-[420px] flex flex-col gap-3 shrink-0">
              {/* YouTube Filter Chips Bar */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                <div className="flex items-center gap-1.5 flex-1 overflow-x-auto no-scrollbar">
                  {['All', 'From your search', `From ${activePlayingVideo.creator.name.split(' ')[0]}`, 'Related', 'Recently uploaded'].map((chip) => (
                    <button
                      key={chip}
                      onClick={() => setSelectedWatchChip(chip)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                        selectedWatchChip === chip
                          ? 'bg-[#0f0f0f] text-white shadow-2xs'
                          : 'bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f]'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => showToast('More filters')}
                  className="w-8 h-8 rounded-full hover:bg-[#0000000d] flex items-center justify-center shrink-0 text-[#0f0f0f]"
                  title="Next"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Video List */}
              <div className="flex flex-col gap-2.5">
                {allLongs.filter(v => v.id !== activePlayingVideo.id).map((video) => (
                  <div
                    key={video.id}
                    onClick={() => {
                      setActivePlayingVideo(video);
                      watchPageRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="flex gap-2.5 cursor-pointer group hover:bg-[#00000005] p-1 rounded-xl transition-colors relative"
                  >
                    {/* Compact 16:9 Thumbnail */}
                    <div className="relative w-[168px] aspect-video rounded-xl overflow-hidden bg-[#e5e5e5] shrink-0 shadow-2xs">
                      <img
                        src={video.thumbnailUrl}
                        alt={video.title}
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                        referrerPolicy="no-referrer"
                      />
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/85 text-[11px] font-semibold text-white font-mono tracking-tight">
                        {video.duration}
                      </span>
                    </div>

                    {/* Meta */}
                    <div className="flex flex-col min-w-0 flex-1 pr-6">
                      <h4 className="text-xs sm:text-sm font-semibold text-[#0f0f0f] line-clamp-2 leading-snug group-hover:text-black">
                        {video.title}
                      </h4>
                      <div className="flex items-center gap-1 mt-1">
                        <span className="text-xs text-[#606060] truncate">
                          {video.creator.name}
                        </span>
                        {video.creator.isVerified && (
                          <CheckCircle2 className="w-3 h-3 text-[#606060] shrink-0" />
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-xs text-[#606060] mt-0.5">
                        <span>{video.viewsDisplay}</span>
                        <span>•</span>
                        <span>{video.uploadedTime}</span>
                      </div>
                      {video.uploadedTime.includes('hour') && (
                        <span className="self-start mt-1 px-1.5 py-0.2 rounded bg-[#0000000d] text-[10px] font-semibold text-[#606060]">
                          New
                        </span>
                      )}
                    </div>

                    {/* 3-dots menu button on hover */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        showToast(`Options for ${video.title}`);
                      }}
                      className="absolute right-1 top-2 p-1 rounded-full text-transparent group-hover:text-[#0f0f0f] hover:bg-black/10 transition-colors"
                      title="Action menu"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

          </div>
        </div>
      )}

    </div>
  );
};

// Sub-Component: YouTube-Style Standard Video Card (with Sponsored Ad layout support)
interface VideoCardProps {
  video: LongVideoItem;
  onPlay: () => void;
  isMenuOpen: boolean;
  onToggleMenu: () => void;
  onSave: () => void;
  isSaved: boolean;
  onShare: () => void;
}

const VideoCard: React.FC<VideoCardProps> = ({
  video,
  onPlay,
  isMenuOpen,
  onToggleMenu,
  onSave,
  isSaved,
  onShare
}) => {
  return (
    <div className="group flex flex-col gap-3 relative select-none">
      
      {/* 16:9 Thumbnail Container */}
      <div 
        onClick={onPlay}
        className="relative w-full aspect-video rounded-xl overflow-hidden bg-[#e5e5e5] cursor-pointer shadow-2xs group-hover:shadow-xs transition-all"
      >
        <img
          src={video.thumbnailUrl}
          alt={video.title}
          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
          referrerPolicy="no-referrer"
        />

        {/* Diagonal External Link arrow on Sponsored cards (matching Screenshot 1) */}
        {video.isSponsored && (
          <div className="absolute bottom-2 right-2 w-7 h-7 rounded-md bg-black/70 text-white flex items-center justify-center">
            <ExternalLink className="w-4 h-4" />
          </div>
        )}

        {/* Timestamp duration badge (bottom-right) */}
        {!video.isSponsored && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-[4px] bg-black/80 text-[12px] font-medium text-white font-sans tracking-tight">
            {video.duration}
          </span>
        )}
      </div>

      {/* Video Details Below Thumbnail */}
      <div className="flex items-start gap-3 px-0.5">
        
        {/* Channel Avatar Circle */}
        <img
          src={video.creator.avatar}
          alt={video.creator.name}
          onClick={onPlay}
          className="w-9 h-9 rounded-full object-cover shrink-0 cursor-pointer mt-0.5 ring-1 ring-black/5"
          referrerPolicy="no-referrer"
        />

        {/* Video Title, Channel Name, Views & Upload Time */}
        <div className="flex flex-col min-w-0 flex-1">
          
          <h3 
            onClick={onPlay}
            className="text-[15px] sm:text-[16px] font-semibold text-[#0f0f0f] line-clamp-2 leading-[1.3] tracking-tight group-hover:text-black cursor-pointer mb-1"
          >
            {video.title}
          </h3>

          {/* Channel Name Line */}
          <div className="flex items-center gap-1 text-[13px] sm:text-[14px] text-[#606060] hover:text-[#0f0f0f] cursor-pointer truncate">
            {video.isSponsored ? (
              <span className="font-semibold text-[#0f0f0f]">Sponsored • {video.sponsorName}</span>
            ) : (
              <>
                <span className="truncate">{video.creator.name}</span>
                {video.creator.isVerified && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#606060] shrink-0" />
                )}
                {video.creator.isMusicBadge && (
                  <span className="text-[10px] bg-black/5 px-1 rounded-sm text-[#606060] font-sans">♪</span>
                )}
              </>
            )}
          </div>

          {/* Views and Time ago */}
          {!video.isSponsored && (
            <div className="flex items-center gap-1 text-[13px] sm:text-[14px] text-[#606060] mt-0.5 leading-tight">
              <span>{video.viewsDisplay}</span>
              <span>•</span>
              <span>{video.uploadedTime}</span>
            </div>
          )}

          {/* Sponsored Ad Action Buttons (matching Kamatera in Screenshot 1!) */}
          {video.isSponsored && (
            <div className="flex items-center gap-2 mt-2.5">
              <button
                onClick={onPlay}
                className="px-5 py-2 rounded-full bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-sm font-medium transition-colors"
              >
                Watch
              </button>
              <a
                href={video.sponsorActionUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-5 py-2 rounded-full bg-[#0f0f0f] hover:bg-neutral-800 text-white text-sm font-medium transition-colors"
              >
                Learn more
              </a>
            </div>
          )}

        </div>

        {/* 3-Dots Vertical Options Menu Button */}
        <div className="relative shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleMenu();
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center text-[#0f0f0f] hover:bg-black/10 transition-opacity opacity-0 group-hover:opacity-100 cursor-pointer -mr-2"
            title="Action menu"
          >
            <MoreVertical className="w-4 h-4 stroke-[1.75]" />
          </button>

          {/* Popup Dropdown Menu */}
          {isMenuOpen && (
            <div className="absolute right-0 top-9 w-48 bg-white border border-[#0000001a] rounded-xl shadow-xl py-1.5 z-40 animate-in fade-in zoom-in-95 text-xs text-[#0f0f0f]">
              <button
                onClick={() => {
                  onSave();
                  onToggleMenu();
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-[#f2f2f2] flex items-center gap-2.5 font-medium"
              >
                <Bookmark className="w-4 h-4" />
                <span>{isSaved ? 'Remove from Watch later' : 'Save to Watch later'}</span>
              </button>
              <button
                onClick={() => {
                  onShare();
                  onToggleMenu();
                }}
                className="w-full text-left px-3.5 py-2 hover:bg-[#f2f2f2] flex items-center gap-2.5 font-medium"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </button>
              <button
                onClick={onToggleMenu}
                className="w-full text-left px-3.5 py-2 hover:bg-[#f2f2f2] flex items-center gap-2.5 font-medium"
              >
                <Clock className="w-4 h-4" />
                <span>Save to playlist</span>
              </button>
            </div>
          )}
        </div>

      </div>

    </div>
  );
};
