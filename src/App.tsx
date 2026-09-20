import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { MobileNav } from './components/MobileNav';
import { PostCard } from './components/PostCard';
import { RightCommentsSidebar } from './components/RightCommentsSidebar';
import { PostDetailModal } from './components/PostDetailModal';
import { CreatePostModal } from './components/CreatePostModal';
import { CommentsDrawer } from './components/CommentsDrawer';
import { ShareDrawer } from './components/ShareDrawer';
import { ShortsFeed } from './components/ShortsFeed';
import { LongsFeed } from './components/LongsFeed';
import { YouPage } from './components/YouPage';
import { UserProfileModal } from './components/UserProfileModal';
import { NotificationsModal } from './components/NotificationsModal';
import { LanguageSelectorModal } from './components/LanguageSelectorModal';
import { AuthModal } from './components/AuthModal';
import { OnboardingFlow, OnboardingStep } from './components/OnboardingFlow';

import { 
  Post, 
  SubBuvaki, 
  ChatChannel, 
  Comment, 
  User, 
  NotificationItem, 
  ViewMode, 
  FilterSort, 
  Theme,
  SUPPORTED_LANGUAGES,
  SupportedLanguage
} from './types';
import { getTranslation } from './lib/translations';
import { claimMediaOwnership } from './lib/videoUploadService';

import { 
  CURRENT_USER,
  SEED_SUB_BUVAKIS, 
  SEED_POSTS,
  SEED_COMMENTS,
  SEED_NOTIFICATIONS 
} from './data/mockData';

const MOCK_POST_IDS = new Set([
  'post_1', 'post_2', 'post_3', 'post_4', 'post_5'
]);

import { 
  initAuth, 
  ensureSeeded, 
  dbLogout,
  subscribeToAuthState,
  subscribeToPosts, 
  subscribeToComments, 
  dbCreatePost, 
  dbDeletePost,
  dbAddComment, 
  dbVote, 
  dbVotePoll, 
  dbSaveUserProfile,
  isMockOrTestPostId,
  isUnauthenticatedProfile
} from './lib/firebase';
import { getTimestampEpoch } from './lib/timeUtils';
import { autoIndexer } from './lib/indexer';
import { deduplicatePosts } from './lib/postUtils';

import { Flame, Sparkles, TrendingUp, MessageSquare, Compass, Check, SquarePen } from 'lucide-react';

export default function App() {
  // Guest state by default; persists logged-in user if saved in localStorage
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('buvaki_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id) {
          if (isUnauthenticatedProfile(parsed)) {
            localStorage.removeItem('buvaki_user');
            return null;
          }
          return {
            ...parsed,
            isFirstTimeUser: false,
            isProfileCompleted: true,
          };
        }
      } catch (err) {
        return null;
      }
    }
    return null;
  });

  // Visitor onboarding state: tracks if user is visiting for the first time
  const [hasVisited, setHasVisited] = useState<boolean>(() => {
    return localStorage.getItem('buvaki_visited') === 'true' || localStorage.getItem('buvaki_user') !== null;
  });
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>('splash');

  const [posts, setPosts] = useState<Post[]>(() => {
    const saved = localStorage.getItem('buvaki_posts');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid = parsed.filter(p => !isMockOrTestPostId(p.id) && !isUnauthenticatedProfile(p.author) && !(p.authorId && isUnauthenticatedProfile({ id: p.authorId })));
          if (valid.length > 0) {
            const clean = deduplicatePosts(valid);
            try {
              localStorage.setItem('buvaki_posts', JSON.stringify(clean));
            } catch {
              // ignore
            }
            return clean;
          }
        }
      } catch (err) {
        // fall through
      }
    }
    return [];
  });

  const [commentsMap, setCommentsMap] = useState<Record<string, Comment[]>>(() => {
    const saved = localStorage.getItem('buvaki_comments');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return { ...SEED_COMMENTS, ...parsed };
      } catch (err) {
        return SEED_COMMENTS;
      }
    }
    return SEED_COMMENTS;
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>(() => {
    const saved = localStorage.getItem('buvaki_notifs');
    return saved ? JSON.parse(saved) : SEED_NOTIFICATIONS;
  });

  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLanguage>(() => {
    const savedLangCode = localStorage.getItem('buvaki_selected_lang');
    if (savedLangCode) {
      const found = SUPPORTED_LANGUAGES.find(l => l.code === savedLangCode);
      if (found) return found;
    }
    return SUPPORTED_LANGUAGES[0];
  });

  const [viewMode, setViewMode] = useState<ViewMode>('feed');
  const [theme, setTheme] = useState<Theme>('light');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilterPill, setActiveFilterPill] = useState<string>('Top');
  const [activeFilter, setActiveFilter] = useState<FilterSort>('hot');
  const [showSavedOnly, setShowSavedOnly] = useState(false);

  // Active post for the right-side comments sidebar on Home feed
  const [activeCenterPostId, setActiveCenterPostId] = useState<string | null>(null);
  const postElementsRef = useRef<Map<string, HTMLElement>>(new Map());

  // Subscribed creators tracking
  const [subscribedCreators, setSubscribedCreators] = useState<Set<string>>(() => {
    const saved = localStorage.getItem('buvaki_subscribed_creators');
    return saved ? new Set(JSON.parse(saved)) : new Set(['u_anidong', '@Anidong_Manhwa']);
  });

  // Drawers for mobile & desktop interactions
  const [drawerCommentsPost, setDrawerCommentsPost] = useState<Post | null>(null);
  const [drawerSharePost, setDrawerSharePost] = useState<Post | null>(null);

  // Feedback Toast
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);

  // Auth Modal State for Guest Interception
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalPrompt, setAuthModalPrompt] = useState<string | undefined>(undefined);

  const handleRequireAuth = (promptReason?: string) => {
    setAuthModalPrompt(promptReason || 'Sign in or create an account to unlock all features on Buvaki');
    setIsAuthModalOpen(true);
  };

  const handleSelectLanguage = (lang: SupportedLanguage) => {
    setSelectedLanguage(lang);
    localStorage.setItem('buvaki_selected_lang', lang.code);
  };

  const currentUserRef = useRef<User | null>(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const handleUpdateUser = async (updated: User) => {
    const previous = currentUser;
    setCurrentUser(updated);
    try {
      localStorage.setItem('buvaki_user', JSON.stringify(updated));
    } catch {
      // ignore storage errors
    }

    // Instantly sync author across all posts in React state
    setPosts((prevPosts) =>
      prevPosts.map((p) => {
        const isAuthor =
          p.authorId === updated.id ||
          p.author?.id === updated.id ||
          (previous && (p.authorId === previous.id || p.author?.id === previous.id)) ||
          (previous?.handle && p.author?.handle?.toLowerCase() === previous.handle.toLowerCase()) ||
          (updated.handle && p.author?.handle?.toLowerCase() === updated.handle.toLowerCase());

        if (isAuthor) {
          return {
            ...p,
            authorId: updated.id,
            author: {
              ...p.author,
              id: updated.id,
              username: updated.username,
              handle: updated.handle,
              avatar: updated.avatar,
              bio: updated.bio || p.author.bio,
            },
          };
        }
        return p;
      })
    );

    // Instantly sync author across all comments in React state
    setCommentsMap((prevMap) => {
      const nextMap = { ...prevMap };
      const syncComms = (comms: Comment[]): Comment[] => {
        return comms.map((c) => {
          const isAuthor =
            c.author?.id === updated.id ||
            (previous && c.author?.id === previous.id) ||
            (previous?.handle && c.author?.handle?.toLowerCase() === previous.handle.toLowerCase()) ||
            (updated.handle && c.author?.handle?.toLowerCase() === updated.handle.toLowerCase());

          const updatedC = isAuthor
            ? {
                ...c,
                author: {
                  ...c.author,
                  id: updated.id,
                  username: updated.username,
                  handle: updated.handle,
                  avatar: updated.avatar,
                },
              }
            : c;

          if (updatedC.replies && updatedC.replies.length > 0) {
            return {
              ...updatedC,
              replies: syncComms(updatedC.replies),
            };
          }
          return updatedC;
        });
      };

      for (const key of Object.keys(nextMap)) {
        nextMap[key] = syncComms(nextMap[key]);
      }
      return nextMap;
    });

    // Persist and deep-synchronize to Firestore in background
    try {
      await dbSaveUserProfile(updated, previous);
    } catch (err) {
      console.warn('Error saving and syncing profile:', err);
    }
  };

  const handleCompleteAuth = (user: User) => {
    const completedUser: User = {
      ...user,
      isFirstTimeUser: false,
      isProfileCompleted: true,
    };
    handleUpdateUser(completedUser);
    setIsAuthModalOpen(false);
  };

  const handleLogout = async () => {
    await dbLogout();
    localStorage.removeItem('buvaki_user');
    setCurrentUser(null);
    setIsProfileOpen(false);
  };

  // Modal states
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [isCreatePostOpen, setIsCreatePostOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isLanguageModalOpen, setIsLanguageModalOpen] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  // Auto-collapse left sidebar by default, matching YouTube's default mini guide rail
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setIsMobileSidebarOpen((prev) => !prev);
    } else {
      setIsSidebarCollapsed((prev) => !prev);
    }
  };

  // Profile action guard
  const handleOpenProfile = () => {
    setShowSavedOnly(false);
    setViewMode('you');
  };

  // Open create post guard
  const handleOpenCreatePost = () => {
    if (!currentUser) {
      handleRequireAuth('Sign in or create an account to create posts and videos');
      return;
    }
    setIsCreatePostOpen(true);
  };

  // Initialize Auth & Seed on startup
  useEffect(() => {
    initAuth().catch(console.warn);
    ensureSeeded().catch(console.warn);
    const unsubAuth = subscribeToAuthState((user) => {
      if (user) {
        setCurrentUser(user);
      }
    });
    return () => {
      if (unsubAuth) unsubAuth();
    };
  }, []);

  // Save changes locally
  useEffect(() => {
    localStorage.setItem('buvaki_posts', JSON.stringify(posts));
  }, [posts]);

  useEffect(() => {
    localStorage.setItem('buvaki_comments', JSON.stringify(commentsMap));
  }, [commentsMap]);

  useEffect(() => {
    localStorage.setItem('buvaki_notifs', JSON.stringify(notifications));
  }, [notifications]);

  useEffect(() => {
    localStorage.setItem('buvaki_subscribed_creators', JSON.stringify(Array.from(subscribedCreators)));
  }, [subscribedCreators]);

  // Subscribe to real-time posts from Firestore
  useEffect(() => {
    const unsub = subscribeToPosts((remotePosts) => {
      if (remotePosts) {
        const validPosts = remotePosts.filter((p) => !isMockOrTestPostId(p.id));
        validPosts.sort((a, b) => {
          const aTime = a.createdAtEpoch || (a.createdAt ? new Date(a.createdAt).getTime() : 0);
          const bTime = b.createdAtEpoch || (b.createdAt ? new Date(b.createdAt).getTime() : 0);
          return bTime - aTime;
        });

        // Ensure currently logged-in user author details are strictly synced across all their posts
        const curr = currentUserRef.current;
        const syncedPosts = curr
          ? validPosts.map((p) => {
              const isUserPost =
                p.authorId === curr.id ||
                p.author?.id === curr.id ||
                (curr.handle && p.author?.handle?.toLowerCase() === curr.handle.toLowerCase());
              if (isUserPost) {
                return {
                  ...p,
                  authorId: curr.id,
                  author: {
                    ...p.author,
                    id: curr.id,
                    username: curr.username,
                    handle: curr.handle,
                    avatar: curr.avatar,
                    bio: curr.bio || p.author.bio,
                  },
                };
              }
              return p;
            })
          : validPosts;

        const cleanSyncedPosts = deduplicatePosts(syncedPosts);
        setPosts(cleanSyncedPosts);
        try {
          localStorage.setItem('buvaki_posts', JSON.stringify(cleanSyncedPosts));
        } catch {
          // ignore storage quota limit
        }
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to real-time comments
  useEffect(() => {
    const unsubs = posts.map((p) =>
      subscribeToComments(p.id, (remoteComments) => {
        if (remoteComments && remoteComments.length > 0) {
          setCommentsMap((prev) => ({
            ...prev,
            [p.id]: remoteComments,
          }));
        }
      })
    );
    return () => unsubs.forEach((u) => u());
  }, [posts.length]);

  // SEO & Head Synchronization
  useEffect(() => {
    let title = 'Buvaki - The Modern Social & Video Platform';
    let desc = 'Explore trending posts, vertical shorts, widescreen videos, and creator updates on Buvaki.';

    if (viewMode === 'shorts') {
      title = 'Shorts | Buvaki';
      desc = 'Watch immersive vertical video shorts, reactions, and music loops on Buvaki.';
    } else if (viewMode === 'longs') {
      title = 'Longs | Buvaki';
      desc = 'Watch long-form widescreen videos, documentaries, and tech guides on Buvaki.';
    } else if (selectedPost) {
      title = `${selectedPost.title} | Buvaki`;
      desc = selectedPost.content.slice(0, 150) || selectedPost.title;
    }

    document.title = title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', desc);
  }, [viewMode, selectedPost]);

  // Post Actions
  const handleVotePost = (postId: string, direction: 'up' | 'down') => {
    if (!currentUser) {
      handleRequireAuth('Sign in or create an account to upvote and support content.');
      return;
    }

    dbVote(currentUser.id, postId, 'post', direction);

    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        let diff = 0;
        let nextVote: 'up' | 'down' | null = direction;

        if (p.userVote === direction) {
          nextVote = null;
          diff = direction === 'up' ? -1 : 1;
        } else if (p.userVote === null) {
          diff = direction === 'up' ? 1 : -1;
        } else {
          diff = direction === 'up' ? 2 : -2;
        }

        return {
          ...p,
          score: p.score + diff,
          userVote: nextVote,
        };
      })
    );
  };

  const handleToggleSavePost = (postId: string) => {
    if (!currentUser) {
      handleRequireAuth('Sign in or create an account to save posts to your library.');
      return;
    }

    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, isSaved: !p.isSaved } : p))
    );
  };

  const handleVotePoll = (postId: string, optionId: string) => {
    if (!currentUser) {
      handleRequireAuth('Sign in or create an account to vote in community polls.');
      return;
    }

    dbVotePoll(postId, optionId, currentUser.id);

    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId || !p.poll) return p;
        if (p.poll.userVotedOptionId === optionId) return p;

        const previousVotedId = p.poll.userVotedOptionId;
        const updatedOptions = p.poll.options.map((opt) => {
          if (opt.id === optionId) {
            return { ...opt, votes: opt.votes + 1 };
          }
          if (opt.id === previousVotedId) {
            return { ...opt, votes: Math.max(0, opt.votes - 1) };
          }
          return opt;
        });

        const totalVotes = previousVotedId
          ? p.poll.totalVotes
          : p.poll.totalVotes + 1;

        return {
          ...p,
          poll: {
            ...p.poll,
            options: updatedOptions,
            totalVotes,
            userVotedOptionId: optionId,
          },
        };
      })
    );
  };

  // Add Comment (works for drawer and modal)
  const handleAddComment = (postId: string, content: string, parentId?: string) => {
    if (!currentUser) {
      handleRequireAuth('Sign in or create an account to comment and join discussions.');
      return;
    }

    dbAddComment(postId, content, currentUser, parentId || null);

    const newComment: Comment = {
      id: `c_${Date.now()}`,
      postId,
      author: currentUser,
      content,
      timestamp: 'Just now',
      score: 1,
      userVote: 'up',
      parentId: parentId || null,
      replies: [],
    };

    setCommentsMap((prevMap) => {
      const list = prevMap[postId] || [];

      if (!parentId) {
        return { ...prevMap, [postId]: [newComment, ...list] };
      }

      const addNested = (arr: Comment[]): Comment[] => {
        return arr.map((item) => {
          if (item.id === parentId) {
            return {
              ...item,
              replies: [newComment, ...(item.replies || [])],
            };
          }
          if (item.replies && item.replies.length > 0) {
            return {
              ...item,
              replies: addNested(item.replies),
            };
          }
          return item;
        });
      };

      return { ...prevMap, [postId]: addNested(list) };
    });

    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, commentCount: p.commentCount + 1 } : p))
    );
    if (selectedPost && selectedPost.id === postId) {
      setSelectedPost((prev) => (prev ? { ...prev, commentCount: prev.commentCount + 1 } : null));
    }
  };

  // Comment Vote
  const handleVoteComment = (commentId: string, direction: 'up' | 'down', targetPostId?: string) => {
    if (!currentUser) {
      handleRequireAuth('Sign in or create an account to vote on comments.');
      return;
    }
    const postId = targetPostId || selectedPost?.id || drawerCommentsPost?.id || activeCenterPostId;
    if (!postId) return;

    dbVote(currentUser.id, commentId, 'comment', direction);

    setCommentsMap((prevMap) => {
      const list = prevMap[postId] || [];

      const updateRecursive = (arr: Comment[]): Comment[] => {
        return arr.map((c) => {
          if (c.id === commentId) {
            let diff = 0;
            let nextVote: 'up' | 'down' | null = direction;
            if (c.userVote === direction) {
              nextVote = null;
              diff = direction === 'up' ? -1 : 1;
            } else if (c.userVote === null) {
              diff = direction === 'up' ? 1 : -1;
            } else {
              diff = direction === 'up' ? 2 : -2;
            }
            return {
              ...c,
              score: c.score + diff,
              userVote: nextVote,
            };
          }
          if (c.replies && c.replies.length > 0) {
            return { ...c, replies: updateRecursive(c.replies) };
          }
          return c;
        });
      };

      return { ...prevMap, [postId]: updateRecursive(list) };
    });
  };

  // Delete Post
  const handleDeletePost = async (postId: string) => {
    await dbDeletePost(postId);
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    if (selectedPost?.id === postId) setSelectedPost(null);
    if (drawerCommentsPost?.id === postId) setDrawerCommentsPost(null);
    if (drawerSharePost?.id === postId) setDrawerSharePost(null);
  };

  // Toggle Subscribe for creator handles
  const handleToggleSubscribe = (authorKey: string) => {
    if (!currentUser) {
      handleRequireAuth('Sign in to subscribe to creators.');
      return;
    }
    setSubscribedCreators((prev) => {
      const next = new Set(prev);
      if (next.has(authorKey)) {
        next.delete(authorKey);
      } else {
        next.add(authorKey);
      }
      return next;
    });
  };

  // Publish Post
  const handlePublishPost = async (postData: Partial<Post>) => {
    if (!currentUser) return;
    const authorUser = currentUser;

    const postId = `post_${Date.now()}`;
    const nowIso = new Date().toISOString();

    const newPost: Post = {
      id: postId,
      subBuvakiId: postData.subBuvakiId || 'general',
      subBuvakiName: postData.subBuvakiName || 'Buvaki Community',
      author: authorUser,
      authorId: authorUser.id,
      mediaId: postData.mediaId,
      title: postData.title || '',
      content: postData.content || '',
      type: postData.type || 'text',
      imageUrl: postData.imageUrl,
      images: postData.images,
      videoUrl: postData.videoUrl,
      linkUrl: postData.linkUrl,
      flair: postData.flair || 'Discussion',
      score: 1,
      userVote: 'up',
      commentCount: 0,
      timestamp: nowIso,
      createdAt: nowIso,
      createdAtEpoch: Date.now(),
      isPinned: false,
      isSaved: false,
      tags: postData.tags || [],
      poll: postData.poll,
      isShort: postData.isShort || false,
      isLong: postData.isLong || false,
      duration: postData.duration,
    };

    // Optimistically update feed with deduplication to prevent double cards
    setPosts((prev) => deduplicatePosts([newPost, ...prev]));

    if (newPost.isShort) setViewMode('shorts');
    else if (newPost.isLong) setViewMode('longs');
    else setViewMode('feed');

    try {
      const createdPost = await dbCreatePost(newPost);
      // Secure referential integrity: link media asset directly to post and owner
      if (newPost.mediaId) {
        claimMediaOwnership(newPost.mediaId, createdPost?.id || newPost.id, authorUser.id).catch(console.warn);
      }
    } catch (err) {
      console.error('Failed to create post in Firestore:', err);
    }
  };

  // Filter & Search Logic
  const filteredPosts = posts.filter((p) => {
    // Separation: Feed contains items published under Posts (text, image, feed video, link, poll)
    if (
      p.isShort === true || 
      p.isLong === true || 
      p.type === 'short' || 
      p.type === 'long' ||
      p.flair === 'Long Video' ||
      p.flair === 'Short Video' ||
      p.tags?.some(t => t.toLowerCase().includes('longvideo') || t.toLowerCase() === '#shorts')
    ) {
      return false;
    }
    if (showSavedOnly && !p.isSaved) return false;

    // Filter by Pill (Matching Screenshot)
    if (activeFilterPill === 'Creator posts') {
      if (!p.author.badges || p.author.badges.length === 0) {
        if (!['ojisan', 'nothing', 'eachgen', 'anidong'].includes(p.author.id.replace('u_', ''))) return false;
      }
    } else if (activeFilterPill === 'Watched') {
      if (!p.userVote && !p.isSaved) return false;
    } else if (activeFilterPill === 'New to you') {
      if (currentUser && (p.author.id === currentUser.id || p.author.handle === currentUser.handle)) return false;
    } else if (activeFilterPill === 'Polls') {
      if (p.type !== 'poll' && !p.poll) return false;
    } else if (activeFilterPill === 'Images') {
      if (p.type !== 'image' && !p.imageUrl && (!p.images || p.images.length === 0)) return false;
    } else if (activeFilterPill === 'Discussions') {
      if (p.type !== 'text') return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = p.title.toLowerCase().includes(q);
      const matchContent = p.content.toLowerCase().includes(q);
      const matchAuthor = p.author.username.toLowerCase().includes(q) || p.author.handle.toLowerCase().includes(q);
      const matchTags = p.tags.some((t) => t.toLowerCase().includes(q));
      return matchTitle || matchContent || matchAuthor || matchTags;
    }
    return true;
  });

  // Sorting
  const sortedPosts = [...filteredPosts].sort((a, b) => {
    if (activeFilterPill === 'Newest' || activeFilter === 'new') {
      return getTimestampEpoch(b.createdAt || b.timestamp) - getTimestampEpoch(a.createdAt || a.timestamp);
    }
    if (activeFilterPill === 'Top' || activeFilterPill === 'Trending' || activeFilter === 'hot' || activeFilter === 'top') {
      return b.score - a.score;
    }
    if (activeFilter === 'discussed') return b.commentCount - a.commentCount;
    return 0;
  });

  const currentPostComments = selectedPost ? commentsMap[selectedPost.id] || [] : [];
  const drawerCommentsList = drawerCommentsPost ? commentsMap[drawerCommentsPost.id] || [] : [];
  const userPublishedPosts = currentUser
    ? posts.filter(
        (p) =>
          p.authorId === currentUser.id ||
          p.author?.id === currentUser.id ||
          (currentUser.handle && p.author?.handle?.toLowerCase() === currentUser.handle.toLowerCase())
      )
    : [];
  const userSavedPosts = posts.filter((p) => p.isSaved);

  const activeCenterPost = useMemo(() => {
    if (!sortedPosts.length) return null;
    if (activeCenterPostId) {
      const found = sortedPosts.find((p) => p.id === activeCenterPostId);
      if (found) return found;
    }
    return sortedPosts[0];
  }, [sortedPosts, activeCenterPostId]);

  const activeCenterComments = activeCenterPost ? commentsMap[activeCenterPost.id] || [] : [];

  const handleFocusPost = (postId: string) => {
    setActiveCenterPostId(postId);
  };

  // Free-flowing feed: passively track which post is in view for the right-side comments sidebar
  useEffect(() => {
    if (viewMode !== 'feed' || sortedPosts.length === 0) return;

    if (!activeCenterPostId && sortedPosts[0]) {
      setActiveCenterPostId(sortedPosts[0].id);
    }

    const onScroll = () => {
      const targetY = 180; // Reading line below navbar
      let closestId: string | null = null;
      let minDistance = Infinity;

      postElementsRef.current.forEach((el, id) => {
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.bottom > 80 && rect.top < window.innerHeight - 80) {
          const dist = Math.abs(rect.top - targetY);
          if (dist < minDistance) {
            minDistance = dist;
            closestId = id;
          }
        }
      });

      if (closestId && closestId !== activeCenterPostId) {
        setActiveCenterPostId(closestId);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
    };
  }, [viewMode, sortedPosts, activeCenterPostId]);

  const t = getTranslation(selectedLanguage.code);

  // If visitor is using the website for the first time, guide through Buvaki onboarding
  if (!hasVisited && !currentUser) {
    return (
      <OnboardingFlow
        currentStep={onboardingStep}
        setStep={setOnboardingStep}
        selectedLanguage={selectedLanguage}
        onSelectLanguage={handleSelectLanguage}
        onCompleteAuth={(user) => {
          handleCompleteAuth(user);
          setHasVisited(true);
          localStorage.setItem('buvaki_visited', 'true');
        }}
        onSkipToApp={() => {
          setHasVisited(true);
          localStorage.setItem('buvaki_visited', 'true');
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#0f0f0f] font-sans transition-colors duration-200 antialiased pb-16 lg:pb-0">
      
      {/* Top Navbar */}
      <Navbar
        viewMode={viewMode}
        setViewMode={setViewMode}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        currentUser={currentUser}
        selectedLanguage={selectedLanguage}
        onOpenCreatePost={handleOpenCreatePost}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onOpenProfile={handleOpenProfile}
        onOpenAuth={() => handleRequireAuth()}
        notifications={notifications}
        onToggleSidebar={handleToggleSidebar}
        onToggleMobileSidebar={() => setIsMobileSidebarOpen(true)}
      />

      {/* Main Container */}
      <div className={`w-full flex pt-14 ${viewMode === 'shorts' ? 'h-screen overflow-hidden' : 'min-h-screen'}`}>
        
        {/* Desktop Sidebar (Left Navigation) */}
        <Sidebar
          activeFilter={activeFilter}
          onChangeFilter={setActiveFilter}
          showSavedOnly={showSavedOnly}
          onToggleSavedOnly={setShowSavedOnly}
          viewMode={viewMode}
          setViewMode={setViewMode}
          selectedLanguage={selectedLanguage}
          onOpenLanguage={() => setIsLanguageModalOpen(true)}
          theme={theme}
          setTheme={setTheme}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed((prev) => !prev)}
          currentUser={currentUser}
          onOpenAuth={() => handleRequireAuth()}
        />

        {/* Center Main Stage */}
        <main className={
          viewMode === 'shorts'
            ? 'flex-1 min-w-0 h-full flex items-center justify-center overflow-hidden relative'
            : (viewMode === 'longs' || viewMode === 'you')
              ? 'flex-1 min-w-0 flex flex-col'
              : 'flex-1 min-w-0 py-2 sm:py-3 px-3 sm:px-4 lg:px-6 flex flex-col gap-3'
        }>
          
          {/* VIEW MODE: FEED */}
          {viewMode === 'feed' && (
            <div className="flex items-start gap-6 w-full max-w-[1700px]">
              
              {/* Home Posts Feed Column - Free-flowing */}
              <div className="flex-1 min-w-0 flex flex-col gap-4 max-w-4xl">
                
                {/* TOP FILTER PILLS BAR (YouTube Chips Style) */}
                <div className="w-full flex items-center justify-between gap-2 overflow-x-auto no-scrollbar py-1">
                  <div className="flex items-center gap-2">
                    {['Top', 'Newest', 'Creator posts', 'Discussions', 'Polls', 'Images'].map((pill) => (
                      <button
                        key={pill}
                        onClick={() => setActiveFilterPill(pill)}
                        className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap transition-colors ${
                          activeFilterPill === pill
                            ? 'bg-[#0f0f0f] text-white shadow-2xs'
                            : 'bg-[#0000000d] hover:bg-[#00000014] text-[#0f0f0f]'
                        }`}
                      >
                        {pill}
                      </button>
                    ))}
                  </div>

                  {/* Send Feedback text link on the right */}
                  <button
                    onClick={() => {
                      setFeedbackToast('Thank you for your feedback! Community feed has been upgraded.');
                      setTimeout(() => setFeedbackToast(null), 3000);
                    }}
                    className="text-xs font-medium text-[#065fd4] hover:underline whitespace-nowrap px-2 shrink-0 cursor-pointer"
                  >
                    Send feedback
                  </button>
                </div>

                {/* Toast confirmation */}
                {feedbackToast && (
                  <div className="p-2.5 rounded-xl bg-[#f2f2f2] border border-[#0000001a] text-xs text-[#0f0f0f] font-medium flex items-center gap-2 animate-in fade-in">
                    <Check className="w-4 h-4 text-[#065fd4]" />
                    <span>{feedbackToast}</span>
                  </div>
                )}

                {/* Community Posts Feed - Free-flowing native scroll */}
                <div className="flex flex-col gap-4">
                  {sortedPosts.length === 0 ? (
                    <div className="p-12 text-center rounded-2xl bg-slate-50 border border-slate-200 flex flex-col items-center gap-3">
                      <Compass className="w-8 h-8 text-slate-400" />
                      <span className="text-sm font-semibold text-slate-600">No community posts found</span>
                      <button
                        onClick={handleOpenCreatePost}
                        className="mt-2 px-4 py-2 rounded-full bg-slate-900 text-white font-bold text-xs hover:bg-slate-800"
                      >
                        Create the first post
                      </button>
                    </div>
                  ) : (
                    sortedPosts.map((post) => {
                      const isSub = subscribedCreators.has(post.author.id) || subscribedCreators.has(post.author.handle);
                      const postComments = commentsMap[post.id] || [];
                      const topComment = postComments[0] || null;
                      const isCenter = (activeCenterPostId || sortedPosts[0]?.id) === post.id;

                      return (
                        <div
                          key={post.id}
                          id={`post-${post.id}`}
                          ref={(el) => {
                            if (el) postElementsRef.current.set(post.id, el);
                            else postElementsRef.current.delete(post.id);
                          }}
                          className="w-full"
                        >
                          <PostCard
                            post={post}
                            currentUser={currentUser}
                            selectedLanguage={selectedLanguage}
                            topComment={topComment}
                            comments={postComments}
                            onAddComment={handleAddComment}
                            onVote={handleVotePost}
                            onSelectPost={(p) => setSelectedPost(p)}
                            onToggleSave={handleToggleSavePost}
                            onVotePoll={handleVotePoll}
                            onDeletePost={handleDeletePost}
                            onOpenComments={(p) => {
                              handleFocusPost(p.id);
                              if (window.innerWidth < 1024) {
                                setDrawerCommentsPost(p);
                              }
                            }}
                            onOpenShare={(p) => setDrawerSharePost(p)}
                            onSubscribeToggle={(authorId) => handleToggleSubscribe(authorId)}
                            isSubscribed={isSub}
                            onRequireAuth={handleRequireAuth}
                            theme={theme}
                            isActiveCenter={isCenter}
                            onFocusPost={(p) => handleFocusPost(p.id)}
                          />
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Floating "Create a post" button */}
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 pointer-events-auto">
                  <button
                    onClick={handleOpenCreatePost}
                    className="flex items-center gap-2.5 px-6 py-3 rounded-full bg-slate-900 text-white font-bold text-sm shadow-xl hover:bg-slate-800 active:scale-95 transition-all cursor-pointer border border-slate-700"
                  >
                    <SquarePen className="w-4 h-4 text-white stroke-[2.5]" />
                    <span>Create a post</span>
                  </button>
                </div>

              </div>

              {/* Dedicated Right Comments Sidebar on Home Feed (Sticky, auto-updates to whichever post is in center) */}
              <RightCommentsSidebar
                activePost={activeCenterPost}
                comments={activeCenterComments}
                currentUser={currentUser}
                selectedLanguage={selectedLanguage}
                onVoteComment={(cId, dir) => handleVoteComment(cId, dir, activeCenterPost?.id)}
                onAddComment={handleAddComment}
                onRequireAuth={handleRequireAuth}
                theme={theme}
              />

            </div>
          )}

          {/* VIEW MODE: SHORTS */}
          {viewMode === 'shorts' && (
            <ShortsFeed
              posts={posts}
              currentUser={currentUser}
              selectedLanguage={selectedLanguage}
              onOpenCreatePost={handleOpenCreatePost}
              onVote={handleVotePost}
              onToggleSave={handleToggleSavePost}
              onSelectPost={(p) => setSelectedPost(p)}
              onRequireAuth={handleRequireAuth}
              onSubscribeToggle={handleToggleSubscribe}
              subscribedCreators={subscribedCreators}
            />
          )}

          {/* VIEW MODE: LONGS */}
          {viewMode === 'longs' && (
            <LongsFeed
              posts={posts}
              currentUser={currentUser}
              selectedLanguage={selectedLanguage}
              onOpenCreatePost={handleOpenCreatePost}
              onVote={handleVotePost}
              onToggleSave={handleToggleSavePost}
              onSelectPost={(p) => setSelectedPost(p)}
              onRequireAuth={handleRequireAuth}
              onSelectShort={() => setViewMode('shorts')}
            />
          )}

          {/* VIEW MODE: YOU (Matches You_expectations.png and You_expectations2.png) */}
          {viewMode === 'you' && (
            <YouPage
              currentUser={currentUser}
              userPosts={userPublishedPosts}
              savedPosts={posts.filter((p) => p.isSaved)}
              onUpdateUser={handleUpdateUser}
              onSelectPost={(p) => setSelectedPost(p)}
              onRequireAuth={handleRequireAuth}
              onNavigateToFeed={() => setViewMode('feed')}
              onOpenCreatePost={handleOpenCreatePost}
              onLogout={handleLogout}
            />
          )}

        </main>

      </div>

      {/* Mobile Bottom Navigation Bar (Screenshot 1) */}
      <MobileNav
        viewMode={viewMode}
        setViewMode={setViewMode}
        currentUser={currentUser}
        onOpenCreatePost={handleOpenCreatePost}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onOpenProfile={handleOpenProfile}
        isMobileSidebarOpen={isMobileSidebarOpen}
        onCloseMobileSidebar={() => setIsMobileSidebarOpen(false)}
        showSavedOnly={showSavedOnly}
        onToggleSavedOnly={setShowSavedOnly}
        selectedLanguage={selectedLanguage}
        onOpenLanguage={() => setIsLanguageModalOpen(true)}
        theme={theme}
        setTheme={setTheme}
        onRequireAuth={handleRequireAuth}
      />

      {/* BOTTOM-SHEET COMMENTS DRAWER (Matching Screenshot 2) */}
      {drawerCommentsPost && (
        <CommentsDrawer
          isOpen={true}
          postId={drawerCommentsPost.id}
          postTitle={drawerCommentsPost.title}
          comments={drawerCommentsList}
          currentUser={currentUser}
          onClose={() => setDrawerCommentsPost(null)}
          onAddComment={(_pid, content, parentId) => handleAddComment(drawerCommentsPost.id, content, parentId)}
          onVoteComment={(commentId, dir) => handleVoteComment(commentId, dir, drawerCommentsPost.id)}
          onRequireAuth={handleRequireAuth}
        />
      )}

      {/* BOTTOM-SHEET SHARE DRAWER (Matching Screenshot 3) */}
      {drawerSharePost && (
        <ShareDrawer
          isOpen={true}
          currentUser={currentUser}
          post={drawerSharePost}
          onClose={() => setDrawerSharePost(null)}
        />
      )}

      {/* Full Modal Post Detail Dialog */}
      {selectedPost && (
        <PostDetailModal
          post={selectedPost}
          comments={currentPostComments}
          currentUser={currentUser}
          selectedLanguage={selectedLanguage}
          onClose={() => setSelectedPost(null)}
          onVotePost={handleVotePost}
          onVoteComment={handleVoteComment}
          onAddComment={handleAddComment}
          onToggleSave={handleToggleSavePost}
          onVotePoll={handleVotePoll}
          onDeletePost={handleDeletePost}
          onRequireAuth={handleRequireAuth}
        />
      )}

      {/* Creator Modal */}
      {isCreatePostOpen && (
        <CreatePostModal
          subBuvakis={SEED_SUB_BUVAKIS}
          onClose={() => setIsCreatePostOpen(false)}
          onSubmitPost={handlePublishPost}
          currentUser={currentUser}
        />
      )}

      {/* User Profile Modal */}
      {isProfileOpen && currentUser && (
        <UserProfileModal
          user={currentUser}
          savedPosts={userSavedPosts}
          userPosts={userPublishedPosts}
          onClose={() => setIsProfileOpen(false)}
          onUpdateBio={(newBio) => {
            handleUpdateUser({ ...currentUser, bio: newBio });
          }}
          onUpdateAvatar={(newAvatar) => {
            handleUpdateUser({ ...currentUser, avatar: newAvatar });
          }}
          onSelectPost={(p) => setSelectedPost(p)}
          onDeletePost={handleDeletePost}
          onLogout={handleLogout}
        />
      )}

      {/* Language Selector Modal */}
      <LanguageSelectorModal
        isOpen={isLanguageModalOpen}
        selectedLanguage={selectedLanguage}
        onSelectLanguage={handleSelectLanguage}
        onClose={() => setIsLanguageModalOpen(false)}
      />

      {/* Notifications Modal */}
      {isNotificationsOpen && (
        <NotificationsModal
          notifications={notifications}
          onClose={() => setIsNotificationsOpen(false)}
          onMarkAllRead={() =>
            setNotifications(notifications.map((n) => ({ ...n, read: true })))
          }
          onSelectNotification={(n) => {
            if (n.targetPostId) {
              const target = posts.find((p) => p.id === n.targetPostId);
              if (target) setSelectedPost(target);
            }
          }}
        />
      )}

      {/* Guest Authentication Modal Interception */}
      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onCompleteAuth={handleCompleteAuth}
        promptReason={authModalPrompt}
        selectedLanguage={selectedLanguage}
      />

    </div>
  );
}
