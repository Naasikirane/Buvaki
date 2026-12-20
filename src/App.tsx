import React, { useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { HomeGrid } from './components/HomeGrid';
import { CreatePage } from './components/CreatePage';
import { WatchPage, WatchRightTab } from './components/WatchPage';
import {
  Post,
  User,
  NotificationItem,
  ViewMode,
  SUPPORTED_LANGUAGES,
  SupportedLanguage,
} from './types';
import {
  dbLoginWithGoogle,
  isUnauthenticatedProfile,
  subscribeToAuthState,
} from './lib/firebase';

type AppRoute =
  | { page: 'home' }
  | { page: 'create' }
  | { page: 'watch'; postId: string };

function getRouteFromPath(pathname: string): AppRoute {
  if (pathname === '/create') return { page: 'create' };
  const watchMatch = pathname.match(/^\/watch\/([^/]+)$/);
  if (watchMatch) {
    return { page: 'watch', postId: decodeURIComponent(watchMatch[1]) };
  }
  return { page: 'home' };
}

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('buvaki_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.id && !isUnauthenticatedProfile(parsed)) {
          return {
            ...parsed,
            isFirstTimeUser: false,
            isProfileCompleted: true,
          };
        }
      } catch {
        return null;
      }
    }
    return null;
  });

  const [isSigningIn, setIsSigningIn] = useState(false);
  const [route, setRoute] = useState<AppRoute>(() =>
    getRouteFromPath(window.location.pathname)
  );
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [watchTab, setWatchTab] = useState<WatchRightTab>(() => {
    const saved = localStorage.getItem('buvaki_watch_tab');
    return saved === 'comments' ? 'comments' : 'related';
  });

  const handleWatchTabChange = useCallback((tab: WatchRightTab) => {
    setWatchTab(tab);
    localStorage.setItem('buvaki_watch_tab', tab);
  }, []);

  const [notifications] = useState<NotificationItem[]>(() => {
    const saved = localStorage.getItem('buvaki_notifs');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return [];
      }
    }
    return [];
  });

  const [selectedLanguage] = useState<SupportedLanguage>(() => {
    const savedLangCode = localStorage.getItem('buvaki_selected_lang');
    if (savedLangCode) {
      const found = SUPPORTED_LANGUAGES.find((l) => l.code === savedLangCode);
      if (found) return found;
    }
    return SUPPORTED_LANGUAGES[0];
  });

  const [viewMode, setViewMode] = useState<ViewMode>('longs');
  const [searchQuery, setSearchQuery] = useState('');

  const navigateTo = useCallback((nextRoute: AppRoute, post?: Post | null) => {
    let targetPath = '/';
    if (nextRoute.page === 'create') {
      targetPath = '/create';
    } else if (nextRoute.page === 'watch') {
      targetPath = `/watch/${encodeURIComponent(nextRoute.postId)}`;
    }
    if (window.location.pathname !== targetPath) {
      window.history.pushState(nextRoute, '', targetPath);
    }
    setSelectedPost(post ?? null);
    setRoute(nextRoute);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(getRouteFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const unsub = subscribeToAuthState((user) => {
      if (user && !isUnauthenticatedProfile(user)) {
        setCurrentUser(user);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (route.page === 'create') {
      document.title = 'Upload video — Buvaki';
    } else if (route.page === 'home') {
      document.title = 'Buvaki';
    }
  }, [route.page]);

  const handleSignIn = useCallback(async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    try {
      const user = await dbLoginWithGoogle(selectedLanguage.name);
      if (user) {
        localStorage.setItem('buvaki_user', JSON.stringify(user));
        setCurrentUser(user);
      }
    } catch (err) {
      console.error('Sign in failed:', err);
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn, selectedLanguage.name]);

  return (
    <div className="min-h-screen bg-white text-[#0f0f0f] font-sans antialiased">
      {route.page !== 'watch' && (
        <Navbar
          viewMode={viewMode}
          setViewMode={(mode) => {
            setViewMode(mode);
            if (route.page !== 'home') navigateTo({ page: 'home' });
          }}
          searchQuery={searchQuery}
          setSearchQuery={(q) => {
            setSearchQuery(q);
            if (q && route.page !== 'home') navigateTo({ page: 'home' });
          }}
          currentUser={currentUser}
          selectedLanguage={selectedLanguage}
          onOpenCreatePost={() => navigateTo({ page: 'create' })}
          onOpenNotifications={() => {}}
          onOpenProfile={() => {}}
          onOpenAuth={handleSignIn}
          onLogoClick={() => navigateTo({ page: 'home' })}
          notifications={notifications}
        />
      )}
      <main>
        {route.page === 'create' ? (
          <CreatePage
            currentUser={currentUser}
            onBack={() => navigateTo({ page: 'home' })}
            onPublished={() => navigateTo({ page: 'home' })}
            onSignIn={handleSignIn}
            isSigningIn={isSigningIn}
          />
        ) : route.page === 'watch' ? (
          <WatchPage
            postId={route.postId}
            initialPost={selectedPost}
            currentUser={currentUser}
            activeTab={watchTab}
            onChangeTab={handleWatchTabChange}
            onBack={() => navigateTo({ page: 'home' })}
            onSelectPost={(post) =>
              navigateTo({ page: 'watch', postId: post.id }, post)
            }
            onSignIn={handleSignIn}
            isSigningIn={isSigningIn}
          />
        ) : (
          <HomeGrid
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
            onSelectPost={(post) =>
              navigateTo({ page: 'watch', postId: post.id }, post)
            }
          />
        )}
      </main>
    </div>
  );
}
