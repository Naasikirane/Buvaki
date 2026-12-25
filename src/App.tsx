import React, { Suspense, lazy, useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { HomeGrid } from './components/HomeGrid';
import { TooltipLayer } from './components/TooltipLayer';
import type { WatchRightTab } from './components/WatchPage';

const CreatePage = lazy(() =>
  import('./components/CreatePage').then((m) => ({ default: m.CreatePage }))
);
const WatchPage = lazy(() =>
  import('./components/WatchPage').then((m) => ({ default: m.WatchPage }))
);
const ProfileSetupModal = lazy(() =>
  import('./components/ProfileSetupModal').then((m) => ({ default: m.ProfileSetupModal }))
);
const ProfilePage = lazy(() =>
  import('./components/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const NotificationsModal = lazy(() =>
  import('./components/NotificationsModal').then((m) => ({ default: m.NotificationsModal }))
);
const LegalPage = lazy(() =>
  import('./components/LegalPage').then((m) => ({ default: m.LegalPage }))
);
const DownloadsPage = lazy(() =>
  import('./components/DownloadsPage').then((m) => ({ default: m.DownloadsPage }))
);
import type { LegalPageType } from './components/LegalPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { verifyOnlineAndRenew } from './lib/offlineDownloads';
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
import {
  markAllNotificationsRead,
  markNotificationRead,
  subscribeToNotifications,
} from './lib/notifications';

type AppRoute =
  | { page: 'home' }
  | { page: 'create' }
  | { page: 'watch'; postId: string }
  | { page: 'profile'; userId?: string }
  | { page: 'downloads' }
  | { page: 'legal'; doc: LegalPageType };

function getRouteFromPath(pathname: string): AppRoute {
  if (pathname === '/create') return { page: 'create' };
  if (pathname === '/profile') return { page: 'profile' };
  if (pathname === '/downloads') return { page: 'downloads' };
  if (pathname === '/about') return { page: 'legal', doc: 'about' };
  if (pathname === '/contact') return { page: 'legal', doc: 'contact' };
  if (pathname === '/privacy') return { page: 'legal', doc: 'privacy' };
  if (pathname === '/terms') return { page: 'legal', doc: 'terms' };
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

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  useEffect(() => {
    if (!currentUser?.id) {
      setNotifications([]);
      return;
    }
    const unsub = subscribeToNotifications(currentUser.id, setNotifications);
    return unsub;
  }, [currentUser?.id]);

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
    } else if (nextRoute.page === 'downloads') {
      targetPath = '/downloads';
    } else if (nextRoute.page === 'legal') {
      targetPath = `/${nextRoute.doc}`;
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

  // Verify real connectivity and renew the 29-day offline playback lease on launch and reconnect
  useEffect(() => {
    verifyOnlineAndRenew();
    const handleOnline = () => {
      verifyOnlineAndRenew();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    if (currentUser && currentUser.isProfileCompleted === false) {
      document.title = 'Create your profile — Buvaki';
    } else if (route.page === 'create') {
      document.title = 'Upload video — Buvaki';
    } else if (route.page === 'home') {
      document.title = 'Buvaki – Watch, Upload & Share Videos';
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
      <Suspense fallback={<div className="min-h-screen bg-white" />}>
        <ProfileSetupModal
          mode="setup"
          initialUser={currentUser}
          onComplete={(completedUser) => setCurrentUser(completedUser)}
          onSignOut={handleSignOut}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#0f0f0f] font-sans antialiased">
      {route.page !== 'profile' && (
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
          onOpenNotifications={() => setIsNotificationsOpen(true)}
          onOpenProfile={() => navigateTo({ page: 'profile' })}
          onOpenDownloads={() => navigateTo({ page: 'downloads' })}
          onOpenAuth={handleSignIn}
          onSignOut={handleSignOut}
          onLogoClick={() => navigateTo({ page: 'home' })}
          notifications={notifications}
        />
      )}
      <main>
        {route.page === 'create' ? (
          <Suspense fallback={<div className="min-h-screen pt-14 bg-white" />}>
            <CreatePage
              currentUser={currentUser}
              onBack={() => navigateTo({ page: 'home' })}
              onPublished={() => navigateTo({ page: 'home' })}
              onSignIn={handleSignIn}
              isSigningIn={isSigningIn}
            />
          </Suspense>
        ) : route.page === 'profile' ? (
          <Suspense fallback={<div className="min-h-screen bg-white" />}>
            <ProfilePage
              profileUserId={route.userId}
              currentUser={currentUser}
              onBack={() => navigateTo({ page: 'home' })}
              onEditProfile={() => setIsEditingProfile(true)}
              onUploadVideo={() => navigateTo({ page: 'create' })}
              onSelectPost={(post) =>
                navigateTo({ page: 'watch', postId: post.id }, post)
              }
              onOpenProfile={(userId) =>
                navigateTo({ page: 'profile', userId })
              }
              onOpenDownloads={() => navigateTo({ page: 'downloads' })}
              onSignIn={handleSignIn}
            />
          </Suspense>
        ) : route.page === 'downloads' ? (
          <Suspense fallback={<div className="min-h-screen pt-14 bg-white" />}>
            <DownloadsPage
              onBack={() => navigateTo({ page: 'home' })}
              onSelectPost={(post) =>
                navigateTo({ page: 'watch', postId: post.id }, post)
              }
            />
          </Suspense>
        ) : route.page === 'watch' ? (
          <Suspense fallback={<div className="min-h-screen bg-white" />}>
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
              onOpenDownloads={() => navigateTo({ page: 'downloads' })}
              onSignIn={handleSignIn}
              isSigningIn={isSigningIn}
            />
          </Suspense>
        ) : route.page === 'legal' ? (
          <Suspense fallback={<div className="min-h-screen pt-14 bg-white" />}>
            <LegalPage
              page={route.doc}
              onBack={() => navigateTo({ page: 'home' })}
              onNavigate={(doc) => navigateTo({ page: 'legal', doc })}
            />
          </Suspense>
        ) : (
          <HomeGrid
            currentUser={currentUser}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
            onSelectPost={(post) =>
              navigateTo({ page: 'watch', postId: post.id }, post)
            }
            onOpenLegal={(doc) => navigateTo({ page: 'legal', doc })}
            onOpenDownloads={() => navigateTo({ page: 'downloads' })}
          />
        )}
      </main>

      {isNotificationsOpen && (
        <Suspense fallback={null}>
          <NotificationsModal
            currentUser={currentUser}
            notifications={notifications}
            onClose={() => setIsNotificationsOpen(false)}
            onMarkAllRead={() => {
              markAllNotificationsRead(notifications);
              setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
            }}
            onSelectNotification={(notif) => {
              if (!notif.read && notif.id) {
                markNotificationRead(notif.id);
                setNotifications((prev) =>
                  prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n))
                );
              }
              if (notif.targetPostId) {
                navigateTo({ page: 'watch', postId: notif.targetPostId });
              } else if (notif.targetUserId) {
                navigateTo({ page: 'profile', userId: notif.targetUserId });
              }
            }}
            onSignIn={handleSignIn}
          />
        </Suspense>
      )}

      {isEditingProfile && currentUser && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
      <OfflineIndicator onOpenDownloads={() => navigateTo({ page: 'downloads' })} />
      <TooltipLayer />
    </div>
  );
}
