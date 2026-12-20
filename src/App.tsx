import React, { useState, useEffect, useCallback } from 'react';
import { Navbar } from './components/Navbar';
import { HomeGrid } from './components/HomeGrid';
import { CreatePage } from './components/CreatePage';
import {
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

type AppPage = 'home' | 'create';

function getPageFromPath(pathname: string): AppPage {
  return pathname === '/create' ? 'create' : 'home';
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
  const [activePage, setActivePage] = useState<AppPage>(() =>
    getPageFromPath(window.location.pathname)
  );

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

  const navigateTo = useCallback((page: AppPage) => {
    const targetPath = page === 'create' ? '/create' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ page }, '', targetPath);
    }
    setActivePage(page);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setActivePage(getPageFromPath(window.location.pathname));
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
    document.title = activePage === 'create' ? 'Upload video — Buvaki' : 'Buvaki';
  }, [activePage]);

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
      <Navbar
        viewMode={viewMode}
        setViewMode={(mode) => {
          setViewMode(mode);
          if (activePage !== 'home') navigateTo('home');
        }}
        searchQuery={searchQuery}
        setSearchQuery={(q) => {
          setSearchQuery(q);
          if (q && activePage !== 'home') navigateTo('home');
        }}
        currentUser={currentUser}
        selectedLanguage={selectedLanguage}
        onOpenCreatePost={() => navigateTo('create')}
        onOpenNotifications={() => {}}
        onOpenProfile={() => {}}
        onOpenAuth={handleSignIn}
        onLogoClick={() => navigateTo('home')}
        notifications={notifications}
      />
      <main>
        {activePage === 'create' ? (
          <CreatePage
            currentUser={currentUser}
            onBack={() => navigateTo('home')}
            onPublished={() => navigateTo('home')}
            onSignIn={handleSignIn}
            isSigningIn={isSigningIn}
          />
        ) : (
          <HomeGrid
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
          />
        )}
      </main>
    </div>
  );
}
