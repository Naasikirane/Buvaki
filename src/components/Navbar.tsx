import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { ViewMode, User, NotificationItem, SupportedLanguage } from '../types';
import { useCountryCode } from '../lib/useCountryCode';
import { NavKawaiiDoodles } from './NavKawaiiDoodles';
import {
  AggregatedSearchEntry,
  buildSearchSuggestions,
  fetchCommunitySearches,
  getRecentSearches,
  recordSearchQuery,
  removeRecentSearch,
} from '../lib/searchAggregation';
import { 
  Search, 
  Plus, 
  Heart, 
  MoreVertical,
  X, 
  LogIn,
  LogOut,
  Moon,
  Sun,
  Globe,
  MessageSquare,
  Menu,
  Mic,
  Clock,
  HardDriveDownload,
  User as UserIcon
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';

interface NavbarProps {
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  currentUser: User | null;
  selectedLanguage: SupportedLanguage;
  onOpenCreatePost: () => void;
  onOpenNotifications: () => void;
  onOpenProfile: () => void;
  onOpenDownloads?: () => void;
  onOpenAuth: () => void;
  onSignOut?: () => void;
  notifications: NotificationItem[];
  onToggleSidebar?: () => void;
  onToggleMobileSidebar?: () => void;
  onOpenLanguage?: () => void;
  onLogoClick?: () => void;
  theme?: string;
}


export const Navbar: React.FC<NavbarProps> = ({
  viewMode,
  setViewMode,
  searchQuery,
  setSearchQuery,
  currentUser,
  selectedLanguage,
  onOpenCreatePost,
  onOpenNotifications,
  onOpenProfile,
  onOpenDownloads,
  onOpenAuth,
  onSignOut,
  notifications,
  onToggleSidebar,
  onOpenLanguage,
  onLogoClick,
  theme = 'light'
}) => {
  const countryCode = useCountryCode();
  const unreadCount = notifications.filter((n) => !n.read).length;
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [draftQuery, setDraftQuery] = useState<string>(searchQuery || '');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => getRecentSearches());
  const [communitySearches, setCommunitySearches] = useState<AggregatedSearchEntry[]>([]);
  const [isListeningVoice, setIsListeningVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDraftQuery(searchQuery || '');
  }, [searchQuery]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setIsSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Load cached/aggregated community search queries when user engages with search bar
  useEffect(() => {
    if (!isSearchFocused && !isSearchExpanded) return;
    let cancelled = false;
    setRecentSearches(getRecentSearches());
    fetchCommunitySearches().then((items) => {
      if (!cancelled) setCommunitySearches(items);
    });
    return () => {
      cancelled = true;
    };
  }, [isSearchFocused, isSearchExpanded]);

  const suggestions = useMemo(
    () =>
      buildSearchSuggestions({
        input: draftQuery,
        recentSearches,
        communitySearches,
        userCountry: countryCode,
        maxItems: 8,
      }),
    [draftQuery, recentSearches, communitySearches, countryCode]
  );

  const handleSubmitSearch = useCallback(
    (rawValue: string) => {
      const cleaned = rawValue.trim();
      setDraftQuery(cleaned);
      setSearchQuery(cleaned);
      setIsSearchFocused(false);
      if (cleaned.length >= 2) {
        recordSearchQuery(cleaned, countryCode).then((nextRecent) => {
          setRecentSearches(nextRecent);
        });
      }
    },
    [setSearchQuery, countryCode]
  );

  const handleClearSearch = useCallback(() => {
    setDraftQuery('');
    setSearchQuery('');
  }, [setSearchQuery]);

  const handleRemoveRecent = useCallback((text: string) => {
    setRecentSearches(removeRecentSearch(text));
  }, []);

  const handleToggleVoiceSearch = useCallback(() => {
    setVoiceError(null);
    if (isListeningVoice && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      setIsListeningVoice(false);
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: any;
      webkitSpeechRecognition?: any;
    };
    const SpeechRecognitionCtor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      setVoiceError('Voice search is not supported in this browser.');
      window.setTimeout(() => setVoiceError(null), 3500);
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = selectedLanguage?.code || navigator.language || 'en-US';
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;

      let latestTranscript = '';

      recognition.onstart = () => {
        setIsListeningVoice(true);
        setIsSearchFocused(true);
      };

      recognition.onresult = (event: any) => {
        let finalText = '';
        let interimText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const chunk = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) {
            finalText += chunk;
          } else {
            interimText += chunk;
          }
        }
        latestTranscript = (finalText || interimText).trim();
        if (latestTranscript) {
          setDraftQuery(latestTranscript);
        }
        if (finalText.trim()) {
          handleSubmitSearch(finalText.trim());
        }
      };

      recognition.onerror = (event: any) => {
        setIsListeningVoice(false);
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setVoiceError('Microphone access was blocked.');
        } else if (event?.error !== 'aborted' && event?.error !== 'no-speech') {
          setVoiceError('Could not capture voice search.');
        }
        window.setTimeout(() => setVoiceError(null), 3500);
      };

      recognition.onend = () => {
        setIsListeningVoice(false);
      };

      recognition.start();
    } catch {
      setIsListeningVoice(false);
      setVoiceError('Could not start voice search.');
      window.setTimeout(() => setVoiceError(null), 3500);
    }
  }, [isListeningVoice, selectedLanguage?.code, handleSubmitSearch]);

  return (
    <>
      <header className={`fixed top-0 inset-x-0 z-50 w-full border-b transition-colors ${
        theme === 'dark' ? 'bg-[#0f0f0f] border-white/10' : 'bg-white border-white'
      }`}>
        <NavKawaiiDoodles dark={theme === 'dark'} />
        <div className={`relative z-10 w-full h-14 flex items-center justify-between pr-3 sm:pr-4 lg:pr-6 gap-2 sm:gap-4 ${
          onToggleSidebar ? '' : 'pl-4 sm:pl-5 lg:pl-6'
        }`}>
          
          {/* Left: Hamburger Menu & YouTube-Style Brand Logo */}
          <div className="flex items-center min-w-0 shrink-0">
            {onToggleSidebar && (
              <div className="w-12 lg:w-[72px] flex items-center justify-center shrink-0">
                <button
                  onClick={onToggleSidebar}
                  className={`w-10 h-10 flex items-center justify-center rounded-[10px] transition-colors focus:outline-none ${
                    theme === 'dark' ? 'hover:bg-white/10 text-white' : 'hover:bg-black/5 text-[#0f0f0f]'
                  }`}
                  data-tooltip="Guide"
                  data-tooltip-placement="bottom"
                  aria-label="Toggle navigation guide"
                >
                  <Menu className="w-5 h-5" />
                </button>
              </div>
            )}

            <button
              onClick={() => {
                if (viewMode !== 'longs') {
                  setViewMode('longs');
                }
                if (searchQuery) {
                  setSearchQuery('');
                  setIsSearchExpanded(false);
                }
                if (onLogoClick) {
                  onLogoClick();
                }
              }}
              className="flex items-center gap-1.5 focus:outline-none h-14 group"
              aria-label="Buvaki home"
            >
              {/* Pink Viewfinder / Play Icon */}
              <div className="relative flex items-center justify-center shrink-0 w-7 h-7 group-hover:opacity-90 transition-opacity">
                <svg
                  viewBox="0 0 100 100"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  className="w-full h-full"
                >
                  <path
                    d="M 14 28 L 14 14 L 28 14 M 72 14 L 86 14 L 86 28 M 14 72 L 14 86 L 28 86 M 72 86 L 86 86 L 86 72"
                    fill="none"
                    stroke="#ff235a"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <rect
                    x="24"
                    y="24"
                    width="52"
                    height="52"
                    rx="4"
                    fill="none"
                    stroke="#ff235a"
                    strokeWidth="5"
                  />
                  <path
                    d="M 31 36.5 L 69 36.5 M 31 45.5 L 59 45.5 M 31 54.5 L 65 54.5 M 31 63.5 L 51 63.5"
                    fill="none"
                    stroke="#ff659c"
                    strokeWidth="4"
                    strokeLinecap="round"
                  />
                  <path
                    d="M 43 36.8 C 43 35.2 44.8 34.2 46.2 35.1 L 66.8 48.3 C 68.1 49.1 68.1 50.9 66.8 51.7 L 46.2 64.9 C 44.8 65.8 43 64.8 43 63.2 Z"
                    fill="none"
                    stroke="#ff235a"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>

              {/* Brand Title & dynamic country superscript badge */}
              <div className="relative inline-flex items-end">
                <span className={`font-['Ubuntu',sans-serif] text-[19px] font-bold tracking-tight lowercase leading-none ${
                  theme === 'dark' ? 'text-white' : 'text-[#0f0f0f]'
                }`}>
                  buvaki
                </span>
                {countryCode && (
                  <sup className="text-[8.5px] font-normal text-[#606060] dark:text-[#aaaaaa] ml-0.5 self-start -mt-1.5 select-none leading-none tracking-normal">
                    {countryCode}
                  </sup>
                )}
              </div>
            </button>
          </div>

          {/* Center: Desktop Search Bar (Exact YouTube Search Box & Voice Mic) */}
          <div className="hidden md:flex flex-1 max-w-2xl mx-auto items-center justify-center px-4">
            <div ref={searchBoxRef} className="relative flex items-center w-full max-w-[540px] lg:max-w-[580px] h-10">
              <div className={`flex-1 flex items-center h-full border rounded-l-[10px] px-4 transition-all ${
                theme === 'dark'
                  ? 'border-white/20 focus-within:border-[#3ea6ff] bg-[#121212]'
                  : 'border-[#cccccc] focus-within:border-[#1c62b9] focus-within:shadow-[inset_0_1px_2px_rgba(0,0,0,0.08)] bg-white'
              }`}>
                <input
                  type="text"
                  value={draftQuery}
                  onChange={(e) => {
                    setDraftQuery(e.target.value);
                    setIsSearchFocused(true);
                  }}
                  onFocus={() => setIsSearchFocused(true)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSubmitSearch(draftQuery);
                    } else if (e.key === 'Escape') {
                      setIsSearchFocused(false);
                    }
                  }}
                  placeholder="Search"
                  className={`w-full bg-transparent text-sm focus:outline-none ${
                    theme === 'dark' ? 'text-white placeholder-[#aaaaaa]' : 'text-[#0f0f0f] placeholder-[#606060]'
                  }`}
                />
                {draftQuery && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="p-1 text-[#606060] hover:text-[#0f0f0f] transition-colors"
                    data-tooltip="Clear"
                    data-tooltip-placement="bottom"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleSubmitSearch(draftQuery)}
                className={`h-full px-6 border border-l-0 rounded-r-[10px] flex items-center justify-center transition-colors ${
                  theme === 'dark'
                    ? 'bg-[#222222] hover:bg-[#272727] border-white/20 text-white'
                    : 'bg-[#f8f8f8] hover:bg-[#f0f0f0] border-[#cccccc] text-[#0f0f0f]'
                }`}
                data-tooltip="Search"
                data-tooltip-placement="bottom"
                aria-label="Search"
              >
                <Search className="w-5 h-5 stroke-[1.75]" />
              </button>

              {/* Real Recent + Aggregated Community Search Suggestions */}
              {isSearchFocused && suggestions.length > 0 && (
                <div className="absolute top-11 left-0 w-full bg-white border border-[#0000001a] rounded-2xl shadow-2xl py-2 z-50 text-left select-none">
                  {suggestions.map((item) => (
                    <div
                      key={item.id}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSubmitSearch(item.text);
                      }}
                      className="flex items-center justify-between gap-2 px-4 py-2 hover:bg-[#f2f2f2] cursor-pointer transition-colors group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.source === 'recent' ? (
                          <Clock className="w-4 h-4 text-[#606060] shrink-0" />
                        ) : (
                          <Search className="w-4 h-4 text-[#606060] shrink-0" />
                        )}
                        <span className="text-sm font-medium text-[#0f0f0f] truncate group-hover:text-black">
                          {item.text}
                        </span>
                      </div>
                      {item.source === 'recent' && (
                        <button
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            handleRemoveRecent(item.text);
                          }}
                          aria-label={`Remove ${item.text} from recent searches`}
                          className="p-1 rounded-full text-[#888888] hover:text-[#0f0f0f] hover:bg-black/5 transition-colors shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            
            {/* Voice Search Microphone Button */}
            <div className="relative ml-3 shrink-0">
              <button
                type="button"
                onClick={handleToggleVoiceSearch}
                aria-pressed={isListeningVoice}
                aria-label={isListeningVoice ? 'Stop voice search' : 'Search with your voice'}
                data-tooltip={isListeningVoice ? 'Stop listening' : 'Voice search'}
                data-tooltip-placement="bottom"
                className={`w-10 h-10 rounded-[10px] flex items-center justify-center transition-colors ${
                  isListeningVoice
                    ? 'bg-[#ff235a] text-white animate-pulse'
                    : theme === 'dark'
                    ? 'bg-[#222222] hover:bg-[#272727] text-white'
                    : 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
                }`}
              >
                <Mic className="w-5 h-5 stroke-[1.75]" />
              </button>
              {voiceError && (
                <div
                  role="status"
                  className="absolute top-12 right-0 w-56 px-3 py-2 rounded-[10px] bg-[#0f0f0f] text-white text-xs shadow-lg z-50"
                >
                  {voiceError}
                </div>
              )}
            </div>
          </div>

          {/* Right: Quick Actions (Create, Notifications, Profile/Auth, and More) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            
            {/* Mobile-only Collapsible Search */}
            <div className="md:hidden relative flex items-center">
              {isSearchExpanded || searchQuery ? (
                <div className="flex items-center gap-2 bg-[#f2f2f2] border border-[#cccccc] rounded-[10px] px-3 py-1.5 shadow-md w-44 sm:w-56 transition-all duration-200">
                  <Search className="w-4 h-4 text-[#606060] shrink-0" />
                  <input
                    type="text"
                    autoFocus
                    value={draftQuery}
                    onChange={(e) => setDraftQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSubmitSearch(draftQuery);
                      }
                    }}
                    placeholder="Search..."
                    className="w-full bg-transparent text-xs text-[#0f0f0f] placeholder-[#606060] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      handleClearSearch();
                      setIsSearchExpanded(false);
                    }}
                    className="text-[#606060] hover:text-[#0f0f0f] p-0.5 rounded-[10px] hover:bg-black/5 transition-colors"
                    data-tooltip="Close search"
                    data-tooltip-placement="bottom"
                    aria-label="Close search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setIsSearchExpanded(true)}
                  className="p-2 rounded-[10px] hover:bg-black/5 text-[#0f0f0f] transition-all"
                  data-tooltip="Search"
                  data-tooltip-placement="bottom"
                  aria-label="Search"
                >
                  <Search className="w-5 h-5 stroke-[1.75]" />
                </button>
              )}
            </div>

            {/* Desktop Quick Action: "+ Create" YouTube Pill Button */}
            <button
              onClick={onOpenCreatePost}
              className={`hidden sm:flex items-center gap-2 px-3.5 py-1.5 rounded-[10px] text-sm font-medium transition-colors ${
                theme === 'dark'
                  ? 'bg-[#272727] hover:bg-[#3f3f3f] text-white'
                  : 'bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f]'
              }`}
              data-tooltip="Create"
              data-tooltip-placement="bottom"
              aria-label="Create a post"
            >
              <Plus className="w-4 h-4 stroke-[2]" />
              <span>Create</span>
            </button>

            {/* Desktop & Mobile: Notifications Bell Icon with YouTube 9+ Badge */}
            <button
              onClick={onOpenNotifications}
              className={`relative p-2.5 rounded-[10px] transition-colors ${
                theme === 'dark' ? 'text-white hover:bg-white/10' : 'text-[#0f0f0f] hover:bg-black/5'
              }`}
              data-tooltip="Notifications"
              data-tooltip-placement="bottom"
              aria-label="Notifications"
            >
              <Heart
                className={`w-5 h-5 stroke-[1.75] ${
                  theme === 'dark' ? 'fill-[#0f0f0f]' : 'fill-white'
                }`}
              />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 px-1 min-w-[16px] h-4 rounded-full bg-[#cc0000] text-white text-[9px] font-bold flex items-center justify-center border-2 border-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {/* Desktop User Profile or YouTube Sign In Pill */}
            {currentUser ? (
              <button
                onClick={onOpenProfile}
                className="flex items-center gap-2 p-0.5 rounded-full focus:outline-none"
                data-tooltip={currentUser.username}
                data-tooltip-placement="bottom"
                aria-label={currentUser.username}
              >
                <img
                  src={currentUser.avatar}
                  alt={currentUser.username}
                  className="w-8 h-8 rounded-full object-cover ring-1 ring-black/10"
                  referrerPolicy="no-referrer"
                />
              </button>
            ) : (
              <button
                onClick={onOpenAuth}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-[10px] border border-[#065fd4] text-[#065fd4] font-medium text-sm transition-colors ${
                  theme === 'dark'
                    ? 'bg-[#0f0f0f] hover:bg-[#065fd4]/15'
                    : 'bg-white hover:bg-[#def1ff]'
                }`}
              >
                <UserIcon className="w-4 h-4 stroke-[2]" />
                <span>Sign in</span>
              </button>
            )}

            {/* 3-Dots Menu Dropdown */}
            <div className="relative">
              <button
                onClick={() => setIsMenuOpen(!isMenuOpen)}
                className={`p-2.5 rounded-[10px] transition-colors ${
                  theme === 'dark' ? 'text-white hover:bg-white/10' : 'text-[#0f0f0f] hover:bg-black/5'
                }`}
                data-tooltip="More options"
                data-tooltip-placement="bottom"
                aria-label="More options"
              >
                <MoreVertical className="w-5 h-5 stroke-[1.75]" />
              </button>

              {isMenuOpen && (
                <>
                  {/* Backdrop for closing dropdown */}
                  <div 
                    className="fixed inset-0 z-40" 
                    onClick={() => setIsMenuOpen(false)} 
                    aria-hidden="true"
                  />

                  <div className="absolute right-0 mt-2 w-52 rounded-2xl bg-white border border-slate-200 shadow-xl py-2 z-50 animate-in fade-in zoom-in-95">
                    {currentUser ? (
                      <>
                        <button
                          onClick={() => {
                            onOpenProfile();
                            setIsMenuOpen(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-xs font-semibold text-slate-900 hover:bg-slate-100 flex items-center gap-2.5"
                        >
                          <img
                            src={currentUser.avatar}
                            alt={currentUser.username}
                            className="w-6 h-6 rounded-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                          <div className="flex flex-col min-w-0">
                            <span className="truncate">{currentUser.username}</span>
                            <span className="text-[10px] text-slate-500">View profile</span>
                          </div>
                        </button>
                        {onSignOut && (
                          <button
                            onClick={() => {
                              onSignOut();
                              setIsMenuOpen(false);
                            }}
                            className="w-full px-4 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-2.5"
                          >
                            <LogOut className="w-4 h-4 text-slate-400" />
                            <span>Sign out</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        onClick={() => {
                          onOpenAuth();
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-semibold text-slate-900 hover:bg-slate-100 flex items-center gap-2.5"
                      >
                        <LogIn className="w-4 h-4 text-sky-600" />
                        <span>Sign in / Register</span>
                      </button>
                    )}

                    <div className="my-1 border-t border-slate-100" />

                    <button
                      onClick={() => {
                        onOpenNotifications();
                        setIsMenuOpen(false);
                      }}
                      className="sm:hidden w-full px-4 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center justify-between"
                    >
                      <div className="flex items-center gap-2.5">
                        <Heart className="w-4 h-4 text-slate-400" />
                        <span>Notifications</span>
                      </div>
                      {unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-[10px] font-bold text-white">
                          {unreadCount}
                        </span>
                      )}
                    </button>

                    {onOpenLanguage && (
                      <button
                        onClick={() => {
                          onOpenLanguage();
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-4 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center justify-between"
                      >
                        <div className="flex items-center gap-2.5">
                          <Globe className="w-4 h-4 text-slate-400" />
                          <span>Language</span>
                        </div>
                        <span className="text-[10px] text-slate-500 font-semibold px-1.5 py-0.5 rounded bg-slate-100 uppercase">
                          {selectedLanguage.code}
                        </span>
                      </button>
                    )}

                    {onOpenDownloads && (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDownloads();
                          setIsMenuOpen(false);
                        }}
                        className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-2.5"
                      >
                        <HardDriveDownload className="w-4 h-4 text-slate-400" />
                        <span>Downloads</span>
                      </button>
                    )}

                    <PWAInstallButton onInstalledOrAction={() => setIsMenuOpen(false)} />

                    <button
                      onClick={() => {
                        onOpenCreatePost();
                        setIsMenuOpen(false);
                      }}
                      className="sm:hidden w-full px-4 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-2.5"
                    >
                      <Plus className="w-4 h-4 text-slate-400" />
                      <span>Create a post</span>
                    </button>
                  </div>
                </>
              )}
            </div>

          </div>

        </div>
      </header>
    </>
  );
};
