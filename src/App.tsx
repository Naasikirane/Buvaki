import React, { useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { HomeGrid } from './components/HomeGrid';
import { CreatePage } from './components/CreatePage';
import { WatchPage, WatchRightTab } from './components/WatchPage';
import { ProfileSetupModal } from './components/ProfileSetupModal';
import { ProfilePage } from './components/ProfilePage';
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
  dbLogout,
  isUnauthenticatedProfile,
  subscribeToAuthState,
} from './lib/firebase';

type AppRoute =
  | { page: 'home' }
  | { page: 'create' }
  | { page: 'watch'; postId: string }
  | { page: 'profile'; userId?: string };

function getRouteFromPath(pathname: string): AppRoute {
  if (pathname === '/create') return { page: 'create' };
  if (pathname === '/profile') return { page: 'profile' };
  const profileMatch = pathname.match(/^\/profile\/([^/]+)$/);
  if (profileMatch) {
    return { page: 'profile', userId: decodeURIComponent(profileMatch[1]) };
  }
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
        if (
          parsed &&
          parsed.id &&
          parsed.isProfileCompleted &&
          parsed.username &&
          parsed.handle &&
          !isUnauthenticatedProfile(parsed)
        ) {
          return parsed;
        }
      } catch {
        return null;
      }
    }
    return null;
  });

  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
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
    } else if (nextRoute.page === 'profile') {
      targetPath = nextRoute.userId
        ? `/profile/${encodeURIComponent(nextRoute.userId)}`
        : '/profile';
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
      } else {
        setCurrentUser(null);
        setIsEditingProfile(false);
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (currentUser && currentUser.isProfileCompleted === false) {
      document.title = 'Create your profile — Buvaki';
    } else if (route.page === 'create') {
      document.title = 'Upload video — Buvaki';
    } else if (route.page === 'home') {
      document.title = 'Buvaki';
    }
  }, [route.page, currentUser]);

  const handleSignIn = useCallback(async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    try {
      const user = await dbLoginWithGoogle(selectedLanguage.name);
      if (user) {
        if (user.isProfileCompleted) {
          localStorage.setItem('buvaki_user', JSON.stringify(user));
        } else {
          localStorage.removeItem('buvaki_user');
        }
        setCurrentUser(user);
      }
    } catch (err) {
      console.error('Sign in failed:', err);
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn, selectedLanguage.name]);

  const handleSignOut = useCallback(async () => {
    await dbLogout();
    localStorage.removeItem('buvaki_user');
    setCurrentUser(null);
    setIsEditingProfile(false);
    if (route.page === 'profile' && !route.userId) {
      navigateTo({ page: 'home' });
    }
  }, [route, navigateTo]);

  if (currentUser && currentUser.isProfileCompleted === false) {
    return (
      <ProfileSetupModal
        mode="setup"
        initialUser={currentUser}
        onComplete={(completedUser) => setCurrentUser(completedUser)}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#0f0f0f] font-sans antialiased">
      {route.page !== 'watch' && route.page !== 'profile' && (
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
          onOpenProfile={() => navigateTo({ page: 'profile' })}
          onOpenAuth={handleSignIn}
          onSignOut={handleSignOut}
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
        ) : route.page === 'profile' ? (
          <ProfilePage
            profileUserId={route.userId}
            currentUser={currentUser}
            onBack={() => navigateTo({ page: 'home' })}
            onEditProfile={() => setIsEditingProfile(true)}
            onUploadVideo={() => navigateTo({ page: 'create' })}
            onSelectPost={(post) =>
              navigateTo({ page: 'watch', postId: post.id }, post)
            }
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
            onOpenProfile={(userId) =>
              navigateTo({ page: 'profile', userId })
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

      {isEditingProfile && currentUser && (
        <ProfileSetupModal
          mode="edit"
          initialUser={currentUser}
          onComplete={(updatedUser) => {
            setCurrentUser(updatedUser);
            setIsEditingProfile(false);
          }}
          onCancel={() => setIsEditingProfile(false)}
          onSignOut={handleSignOut}
        />
      )}
    </div>
  );
}
