import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Film,
  Gauge,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';

export interface UpNextVideo {
  id: string;
  title: string;
  thumbnailUrl?: string;
  authorName?: string;
  duration?: string;
}

interface VideoPlayerProps {
  src?: string;
  poster?: string;
  title: string;
  autoPlay?: boolean;
  canPlay: boolean;
  upNext?: UpNextVideo | null;
  onPlayNext?: () => void;
  onError?: () => void;
}

const AUTOPLAY_STORAGE_KEY = 'buvaki_autoplay_next';
const AUTOPLAY_EVENT_NAME = 'buvaki:autoplay-change';
const COUNTDOWN_SECONDS = 10;

function readGlobalAutoPlay(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    const raw = window.localStorage.getItem(AUTOPLAY_STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function writeGlobalAutoPlay(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTOPLAY_STORAGE_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
  try {
    window.dispatchEvent(
      new CustomEvent(AUTOPLAY_EVENT_NAME, { detail: enabled })
    );
  } catch {
    // Ignore event dispatch errors
  }
}

const REVERSE_SPEEDS = [-4, -3, -2, -1.5, -1, -0.5];
const FORWARD_SPEEDS = [0.25, 0.5, 1, 1.25, 1.5, 2, 3, 4];

interface ResolutionOption {
  id: string;
  label: string;
  badge?: string;
  height?: number;
}

const RESOLUTION_OPTIONS: ResolutionOption[] = [
  { id: 'auto', label: 'Auto' },
  { id: '2160p', label: '2160p', badge: '4K', height: 2160 },
  { id: '1440p', label: '1440p', badge: '2K', height: 1440 },
  { id: '1080p', label: '1080p', badge: 'HD', height: 1080 },
  { id: '720p', label: '720p', badge: 'HD', height: 720 },
  { id: '480p', label: '480p', height: 480 },
  { id: '360p', label: '360p', height: 360 },
];

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function detectResolutionLabel(height: number): string {
  if (height >= 2160) return '4K';
  if (height >= 1440) return '1440p';
  if (height >= 1080) return '1080p';
  if (height >= 720) return '720p';
  if (height >= 480) return '480p';
  if (height > 0) return '360p';
  return '';
}

function formatRateLabel(rate: number): string {
  return `${rate}x`;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  src,
  poster,
  title,
  autoPlay = true,
  canPlay,
  upNext = null,
  onPlayNext,
  onError,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const reverseRafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number | null>(null);
  const speedMenuRef = useRef<HTMLDivElement>(null);
  const resMenuRef = useRef<HTMLDivElement>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isReversePlaying, setIsReversePlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [resolution, setResolution] = useState('auto');
  const [nativeHeight, setNativeHeight] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isControlsVisible, setIsControlsVisible] = useState(true);
  const [isDraggingSeek, setIsDraggingSeek] = useState(false);
  const [openMenu, setOpenMenu] = useState<'speed' | 'resolution' | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  const [autoPlayNext, setAutoPlayNext] = useState<boolean>(() => readGlobalAutoPlay());
  const [isEnded, setIsEnded] = useState(false);
  const [countdown, setCountdown] = useState<number>(COUNTDOWN_SECONDS);
  const [isCountdownCanceled, setIsCountdownCanceled] = useState(false);
  const [upNextThumbFailed, setUpNextThumbFailed] = useState(false);
  const countdownFiredRef = useRef(false);

  // Sync global autoplay toggle across tabs and player instances
  useEffect(() => {
    const onCustomChange = (e: Event) => {
      const detail = (e as CustomEvent<boolean>).detail;
      if (typeof detail === 'boolean') setAutoPlayNext(detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === AUTOPLAY_STORAGE_KEY) {
        setAutoPlayNext(e.newValue !== 'false');
      }
    };
    window.addEventListener(AUTOPLAY_EVENT_NAME, onCustomChange);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(AUTOPLAY_EVENT_NAME, onCustomChange);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleAutoPlayNext = useCallback(() => {
    const next = !autoPlayNext;
    setAutoPlayNext(next);
    writeGlobalAutoPlay(next);
    if (!next) {
      setIsCountdownCanceled(false);
    } else if (isEnded) {
      setIsCountdownCanceled(false);
      setCountdown(COUNTDOWN_SECONDS);
      countdownFiredRef.current = false;
    }
  }, [autoPlayNext, isEnded]);

  const handlePlayNextNow = useCallback(() => {
    if (!onPlayNext || !upNext) return;
    countdownFiredRef.current = true;
    setIsEnded(false);
    onPlayNext();
  }, [onPlayNext, upNext]);

  const stopReverseLoop = useCallback(() => {
    if (reverseRafRef.current !== null) {
      cancelAnimationFrame(reverseRafRef.current);
      reverseRafRef.current = null;
    }
    lastFrameTimeRef.current = null;
    setIsReversePlaying(false);
  }, []);

  const handleReplay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    stopReverseLoop();
    setIsEnded(false);
    setIsCountdownCanceled(false);
    setCountdown(COUNTDOWN_SECONDS);
    countdownFiredRef.current = false;
    video.currentTime = 0;
    setCurrentTime(0);
    video.playbackRate = playbackRate > 0 ? playbackRate : 1;
    video.play().catch(() => {});
  }, [playbackRate, stopReverseLoop]);

  const startReverseLoop = useCallback(
    (rate: number) => {
      stopReverseLoop();
      const video = videoRef.current;
      if (!video) return;

      video.pause();
      if (video.currentTime <= 0.05 && Number.isFinite(video.duration) && video.duration > 0) {
        video.currentTime = video.duration;
      }

      setIsReversePlaying(true);
      setIsPlaying(true);

      const step = (now: number) => {
        const v = videoRef.current;
        if (!v) {
          stopReverseLoop();
          return;
        }
        if (lastFrameTimeRef.current === null) {
          lastFrameTimeRef.current = now;
        }
        const deltaSec = Math.min(0.1, (now - lastFrameTimeRef.current) / 1000);
        lastFrameTimeRef.current = now;

        const nextTime = v.currentTime - deltaSec * Math.abs(rate);
        if (nextTime <= 0) {
          v.currentTime = 0;
          setCurrentTime(0);
          stopReverseLoop();
          setIsPlaying(false);
          return;
        }
        v.currentTime = nextTime;
        setCurrentTime(nextTime);
        reverseRafRef.current = requestAnimationFrame(step);
      };

      reverseRafRef.current = requestAnimationFrame(step);
    },
    [stopReverseLoop]
  );

  // Stop reverse loop and reset end-screen state when source changes or unmounts
  useEffect(() => {
    stopReverseLoop();
    setThumbFailed(false);
    setUpNextThumbFailed(false);
    setIsEnded(false);
    setIsCountdownCanceled(false);
    setCountdown(COUNTDOWN_SECONDS);
    countdownFiredRef.current = false;
    return () => stopReverseLoop();
  }, [src, stopReverseLoop]);

  // Manage 10-second countdown when video ends and global Autoplay is enabled
  const shouldCountDown =
    isEnded && Boolean(upNext && onPlayNext) && autoPlayNext && !isCountdownCanceled;

  useEffect(() => {
    if (!shouldCountDown) return;
    if (countdown <= 0) {
      if (!countdownFiredRef.current) {
        countdownFiredRef.current = true;
        handlePlayNextNow();
      }
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [shouldCountDown, countdown, handlePlayNextNow]);

  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    setIsControlsVisible(true);
    if (openMenu || isDraggingSeek) return;
    hideTimerRef.current = window.setTimeout(() => {
      const v = videoRef.current;
      const active = (v && !v.paused) || isReversePlaying;
      if (active) {
        setIsControlsVisible(false);
      }
    }, 2600);
  }, [openMenu, isDraggingSeek, isReversePlaying]);

  useEffect(() => {
    if (openMenu || !isPlaying) {
      setIsControlsVisible(true);
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    } else {
      scheduleHideControls();
    }
  }, [openMenu, isPlaying, scheduleHideControls]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  // Close menus on outside click
  useEffect(() => {
    if (!openMenu) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const inSpeed = speedMenuRef.current?.contains(target);
      const inRes = resMenuRef.current?.contains(target);
      if (!inSpeed && !inRes) {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [openMenu]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video || !canPlay) return;

    if (playbackRate < 0) {
      if (isReversePlaying) {
        stopReverseLoop();
        setIsPlaying(false);
      } else {
        startReverseLoop(playbackRate);
      }
      return;
    }

    stopReverseLoop();
    if (video.paused) {
      if (isEnded) {
        setIsEnded(false);
        setIsCountdownCanceled(false);
        setCountdown(COUNTDOWN_SECONDS);
        countdownFiredRef.current = false;
      }
      video.playbackRate = playbackRate;
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    scheduleHideControls();
  }, [canPlay, playbackRate, isReversePlaying, isEnded, startReverseLoop, stopReverseLoop, scheduleHideControls]);

  const applySpeed = useCallback(
    (rate: number) => {
      const video = videoRef.current;
      setPlaybackRate(rate);
      if (!video) return;

      const wasActive = !video.paused || isReversePlaying;
      if (rate < 0) {
        if (wasActive) {
          startReverseLoop(rate);
        } else {
          stopReverseLoop();
        }
      } else {
        stopReverseLoop();
        video.playbackRate = rate;
        if (wasActive) {
          video.play().catch(() => {});
        }
      }
      scheduleHideControls();
    },
    [isReversePlaying, startReverseLoop, stopReverseLoop, scheduleHideControls]
  );

  const seekBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration)) return;
      const next = Math.max(0, Math.min(video.duration, video.currentTime + delta));
      video.currentTime = next;
      setCurrentTime(next);
      if (isEnded && next < video.duration - 0.5) {
        setIsEnded(false);
        setIsCountdownCanceled(false);
        setCountdown(COUNTDOWN_SECONDS);
      }
      scheduleHideControls();
    },
    [scheduleHideControls, isEnded]
  );

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.muted || video.volume === 0) {
      video.muted = false;
      if (video.volume === 0) {
        video.volume = 0.8;
        setVolume(0.8);
      }
      setIsMuted(false);
    } else {
      video.muted = true;
      setIsMuted(true);
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  const handleVolumeChange = (nextVol: number) => {
    const video = videoRef.current;
    if (!video) return;
    const clamped = Math.max(0, Math.min(1, nextVol));
    video.volume = clamped;
    video.muted = clamped === 0;
    setVolume(clamped);
    setIsMuted(clamped === 0);
  };

  const toggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  }, []);

  // Keyboard shortcuts (ignore while typing in inputs/textareas)
  useEffect(() => {
    if (!canPlay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) {
        return;
      }

      if (e.code === 'Space' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key === 'Escape' && openMenu) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canPlay, togglePlayPause, seekBy, toggleMute, toggleFullscreen, openMenu]);

  // Scrubbing handlers
  const updateSeekFromClientX = useCallback((clientX: number) => {
    const bar = progressRef.current;
    const video = videoRef.current;
    if (!bar || !video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextTime = ratio * video.duration;
    video.currentTime = nextTime;
    setCurrentTime(nextTime);
  }, []);

  useEffect(() => {
    if (!isDraggingSeek) return;
    const onMove = (e: MouseEvent) => updateSeekFromClientX(e.clientX);
    const onUp = () => setIsDraggingSeek(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDraggingSeek, updateSeekFromClientX]);

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const detectedAutoLabel = detectResolutionLabel(nativeHeight);
  const activeResDisplay =
    resolution === 'auto'
      ? detectedAutoLabel || 'Auto'
      : resolution === '2160p'
      ? '4K'
      : resolution;

  if (!canPlay) {
    return (
      <div className="relative w-full h-full flex items-center justify-center bg-black rounded-none">
        {poster && !thumbFailed ? (
          <img
            src={poster}
            alt={title}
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
    );
  }

  return (
    <div
      ref={containerRef}
      onMouseMove={scheduleHideControls}
      onMouseLeave={() => {
        if (!openMenu && isPlaying) setIsControlsVisible(false);
      }}
      onContextMenu={(e) => e.preventDefault()}
      className="relative w-full h-full bg-black rounded-none overflow-hidden select-none flex items-center justify-center"
    >
      <video
        ref={videoRef}
        key={src}
        src={src}
        poster={poster || undefined}
        autoPlay={autoPlay}
        playsInline
        controlsList="nodownload"
        onContextMenu={(e) => e.preventDefault()}
        onClick={togglePlayPause}
        onDoubleClick={toggleFullscreen}
        onPlay={() => {
          if (playbackRate >= 0) {
            setIsPlaying(true);
            setIsEnded(false);
            setIsCountdownCanceled(false);
            countdownFiredRef.current = false;
          }
        }}
        onPause={() => {
          if (!isReversePlaying) setIsPlaying(false);
        }}
        onEnded={() => {
          if (!isReversePlaying) {
            setIsPlaying(false);
            setIsEnded(true);
            setIsCountdownCanceled(false);
            setCountdown(COUNTDOWN_SECONDS);
            countdownFiredRef.current = false;
          }
          setIsControlsVisible(true);
        }}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setDuration(Number.isFinite(v.duration) ? v.duration : 0);
          setNativeHeight(v.videoHeight || 0);
          if (playbackRate > 0) {
            v.playbackRate = playbackRate;
          }
        }}
        onTimeUpdate={(e) => {
          if (!isDraggingSeek && !isReversePlaying) {
            setCurrentTime(e.currentTarget.currentTime);
          }
        }}
        onProgress={(e) => {
          const v = e.currentTarget;
          if (v.buffered.length > 0) {
            setBufferedEnd(v.buffered.end(v.buffered.length - 1));
          }
        }}
        onVolumeChange={(e) => {
          setVolume(e.currentTarget.volume);
          setIsMuted(e.currentTarget.muted || e.currentTarget.volume === 0);
        }}
        onError={onError}
        className="w-full h-full object-contain bg-black rounded-none cursor-pointer"
      />

      {/* Up Next End-Screen Overlay with 10-Second Autoplay Countdown */}
      {isEnded && upNext && onPlayNext && (
        <div className="absolute inset-0 z-10 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 pb-20">
          <div className="w-full max-w-[440px] flex flex-col items-center text-center text-white">
            <p className="text-[12px] font-medium uppercase tracking-wider text-white/75 tabular-nums">
              {shouldCountDown ? `Up next in ${countdown}` : 'Up next'}
            </p>

            {/* Next Video Preview Card */}
            <button
              type="button"
              onClick={handlePlayNextNow}
              className="mt-3 w-full group flex items-center gap-3.5 p-2.5 rounded-[12px] bg-white/10 hover:bg-white/15 border border-white/12 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <div className="relative aspect-video w-32 sm:w-40 shrink-0 rounded-[8px] overflow-hidden bg-black/50">
                {upNext.thumbnailUrl && !upNextThumbFailed ? (
                  <img
                    src={upNext.thumbnailUrl}
                    alt={upNext.title}
                    referrerPolicy="no-referrer"
                    onError={() => setUpNextThumbFailed(true)}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Film className="w-6 h-6 text-white/40" />
                  </div>
                )}

                {/* Play icon / circular countdown indicator */}
                <div className="absolute inset-0 bg-black/35 flex items-center justify-center">
                  <div className="relative w-11 h-11 flex items-center justify-center">
                    {shouldCountDown && (
                      <svg
                        viewBox="0 0 44 44"
                        className="absolute inset-0 w-full h-full -rotate-90"
                        aria-hidden="true"
                      >
                        <circle
                          cx="22"
                          cy="22"
                          r="19"
                          fill="rgba(0,0,0,0.55)"
                          stroke="rgba(255,255,255,0.25)"
                          strokeWidth="3"
                        />
                        <circle
                          cx="22"
                          cy="22"
                          r="19"
                          fill="none"
                          stroke="#ff235a"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 19}
                          strokeDashoffset={
                            2 * Math.PI * 19 * (1 - countdown / COUNTDOWN_SECONDS)
                          }
                          className="transition-[stroke-dashoffset] duration-1000 linear"
                        />
                      </svg>
                    )}
                    <Play
                      className={`relative w-4 h-4 fill-white text-white translate-x-0.5 ${
                        shouldCountDown ? '' : 'drop-shadow'
                      }`}
                    />
                  </div>
                </div>

                {upNext.duration && (
                  <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-[4px] bg-black/80 text-white text-[10px] font-medium leading-none tabular-nums">
                    {upNext.duration}
                  </span>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-semibold leading-snug text-white line-clamp-2">
                  {upNext.title}
                </p>
                {upNext.authorName && (
                  <p className="mt-1 text-[12px] text-white/70 truncate">
                    {upNext.authorName}
                  </p>
                )}
              </div>
            </button>

            {/* Action Buttons */}
            <div className="mt-4 flex items-center justify-center gap-2.5">
              {shouldCountDown ? (
                <button
                  type="button"
                  onClick={() => setIsCountdownCanceled(true)}
                  className="h-9 px-4 rounded-[10px] bg-white/15 hover:bg-white/25 text-white text-[13px] font-medium transition-colors"
                >
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleReplay}
                  className="h-9 px-4 rounded-[10px] bg-white/15 hover:bg-white/25 text-white text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Replay</span>
                </button>
              )}
              <button
                type="button"
                onClick={handlePlayNextNow}
                className="h-9 px-4 rounded-[10px] bg-[#ff235a] hover:bg-[#e51c4e] text-white text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-white" />
                <span>Play now</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Controls Overlay */}
      <div
        className={`absolute inset-x-0 bottom-0 z-20 pt-14 pb-2.5 px-3 sm:px-4 bg-gradient-to-t from-black/90 via-black/55 to-transparent transition-opacity duration-200 ${
          isControlsVisible || isEnded ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        {/* Scrubbable Progress Bar */}
        <div
          ref={progressRef}
          onMouseDown={(e) => {
            setIsDraggingSeek(true);
            updateSeekFromClientX(e.clientX);
          }}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          tabIndex={0}
          className="group relative h-4 flex items-center cursor-pointer mb-1.5"
        >
          <div className="relative w-full h-1 group-hover:h-1.5 bg-white/25 rounded-full transition-all overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-white/40"
              style={{ width: `${bufferedPct}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 bg-[#ff235a]"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span
            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-[#ff235a] shadow opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"
            style={{ left: `${progressPct}%` }}
          />
        </div>

        {/* Controls Row */}
        <div className="flex items-center justify-between gap-2 text-white">
          {/* Left Controls */}
          <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              data-tooltip={isPlaying ? 'Pause' : 'Play'}
              data-tooltip-shortcut="k"
              data-tooltip-placement="top"
              className="w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-white/15 transition-colors shrink-0"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-white" />
              ) : (
                <Play className="w-4 h-4 fill-white translate-x-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => seekBy(-10)}
              aria-label="Back 10 seconds"
              data-tooltip="Back 10s"
              data-tooltip-placement="top"
              className="hidden sm:flex w-8 h-8 rounded-[8px] items-center justify-center hover:bg-white/15 transition-colors shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => seekBy(10)}
              aria-label="Forward 10 seconds"
              data-tooltip="Forward 10s"
              data-tooltip-placement="top"
              className="hidden sm:flex w-8 h-8 rounded-[8px] items-center justify-center hover:bg-white/15 transition-colors shrink-0"
            >
              <RotateCw className="w-4 h-4" />
            </button>

            {/* Volume */}
            <div className="group/vol flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleMute}
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                data-tooltip={isMuted ? 'Unmute' : 'Mute'}
                data-tooltip-shortcut="m"
                data-tooltip-placement="top"
                className="w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-white/15 transition-colors"
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={isMuted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => handleVolumeChange(parseFloat(e.target.value))}
                className="hidden sm:block w-16 accent-[#ff235a] h-1 cursor-pointer"
              />
            </div>

            {/* Time */}
            <span className="ml-1 text-[12px] text-white/90 tabular-nums whitespace-nowrap">
              {formatTime(currentTime)}
              <span className="text-white/50 mx-1">/</span>
              {formatTime(duration)}
            </span>
          </div>

          {/* Right Controls: Autoplay Toggle, Playback Speed, Resolution, Fullscreen */}
          <div className="flex items-center gap-1 shrink-0">
            {/* Global Autoplay Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={autoPlayNext}
              aria-label={autoPlayNext ? 'Autoplay is on' : 'Autoplay is off'}
              data-tooltip={
                autoPlayNext
                  ? 'Autoplay is on'
                  : 'Autoplay is off'
              }
              data-tooltip-placement="top"
              onClick={toggleAutoPlayNext}
              className="h-8 px-1.5 rounded-[8px] flex items-center justify-center hover:bg-white/15 transition-colors shrink-0"
            >
              <span
                className={`relative w-8 h-4 rounded-full transition-colors duration-200 flex items-center ${
                  autoPlayNext ? 'bg-white/35' : 'bg-white/20'
                }`}
              >
                <span
                  className={`absolute w-[18px] h-[18px] rounded-full shadow flex items-center justify-center transition-transform duration-200 ${
                    autoPlayNext
                      ? 'translate-x-[15px] bg-[#ff235a] text-white'
                      : 'translate-x-0 bg-white text-[#0f0f0f]'
                  }`}
                >
                  {autoPlayNext ? (
                    <Play className="w-2.5 h-2.5 fill-white translate-x-[0.5px]" />
                  ) : (
                    <Pause className="w-2.5 h-2.5 fill-[#0f0f0f]" />
                  )}
                </span>
              </span>
            </button>

            {/* Playback Speed Menu (-4x to +4x) */}
            <div ref={speedMenuRef} className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenMenu((prev) => (prev === 'speed' ? null : 'speed'))
                }
                aria-label="Playback speed"
                aria-expanded={openMenu === 'speed'}
                data-tooltip="Playback speed"
                data-tooltip-placement="top"
                className={`h-8 px-2 rounded-[8px] inline-flex items-center gap-1.5 text-[12px] font-medium tabular-nums transition-colors ${
                  openMenu === 'speed' || playbackRate !== 1
                    ? 'bg-white/20 text-white'
                    : 'hover:bg-white/15 text-white/95'
                }`}
              >
                <Gauge className="w-4 h-4 shrink-0" />
                <span>{formatRateLabel(playbackRate)}</span>
              </button>

              {openMenu === 'speed' && (
                <div
                  role="menu"
                  aria-label="Playback speed options"
                  className="absolute bottom-10 right-0 w-56 rounded-[10px] bg-[#111111]/95 backdrop-blur-md border border-white/12 shadow-2xl p-2.5 z-30"
                >
                  <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/50">
                    Playback speed
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {/* Reverse column */}
                    <div>
                      <p className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-white/45">
                        Reverse
                      </p>
                      <div className="space-y-0.5">
                        {REVERSE_SPEEDS.map((rate) => {
                          const active = playbackRate === rate;
                          return (
                            <button
                              key={rate}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                applySpeed(rate);
                                setOpenMenu(null);
                              }}
                              className={`w-full h-7 px-2 rounded-[7px] text-xs font-medium tabular-nums flex items-center justify-between transition-colors ${
                                active
                                  ? 'bg-[#ff235a] text-white'
                                  : 'text-white/85 hover:bg-white/10'
                              }`}
                            >
                              <span>{rate}x</span>
                              {active && <Check className="w-3.5 h-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Forward column */}
                    <div>
                      <p className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-white/45">
                        Forward
                      </p>
                      <div className="space-y-0.5">
                        {FORWARD_SPEEDS.map((rate) => {
                          const active = playbackRate === rate;
                          return (
                            <button
                              key={rate}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                applySpeed(rate);
                                setOpenMenu(null);
                              }}
                              className={`w-full h-7 px-2 rounded-[7px] text-xs font-medium tabular-nums flex items-center justify-between transition-colors ${
                                active
                                  ? 'bg-[#ff235a] text-white'
                                  : 'text-white/85 hover:bg-white/10'
                              }`}
                            >
                              <span>{rate === 1 ? 'Normal' : `${rate}x`}</span>
                              {active && <Check className="w-3.5 h-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Resolution Menu (up to 4K) */}
            <div ref={resMenuRef} className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenMenu((prev) => (prev === 'resolution' ? null : 'resolution'))
                }
                aria-label="Resolution"
                aria-expanded={openMenu === 'resolution'}
                data-tooltip="Resolution"
                data-tooltip-placement="top"
                className={`h-8 px-2 rounded-[8px] inline-flex items-center gap-1.5 text-[12px] font-medium tabular-nums transition-colors ${
                  openMenu === 'resolution' || resolution !== 'auto'
                    ? 'bg-white/20 text-white'
                    : 'hover:bg-white/15 text-white/95'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4 shrink-0" />
                <span>{activeResDisplay}</span>
              </button>

              {openMenu === 'resolution' && (
                <div
                  role="menu"
                  aria-label="Resolution options"
                  className="absolute bottom-10 right-0 w-44 rounded-[10px] bg-[#111111]/95 backdrop-blur-md border border-white/12 shadow-2xl p-2 z-30"
                >
                  <p className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/50">
                    Resolution
                  </p>
                  <div className="space-y-0.5">
                    {RESOLUTION_OPTIONS.map((opt) => {
                      const active = resolution === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => {
                            setResolution(opt.id);
                            setOpenMenu(null);
                          }}
                          className={`w-full h-8 px-2 rounded-[7px] text-xs font-medium flex items-center justify-between transition-colors ${
                            active
                              ? 'bg-[#ff235a] text-white'
                              : 'text-white/85 hover:bg-white/10'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 tabular-nums">
                            <span>
                              {opt.id === 'auto' && detectedAutoLabel
                                ? `Auto (${detectedAutoLabel})`
                                : opt.label}
                            </span>
                            {opt.badge && (
                              <span
                                className={`text-[9px] font-bold px-1 py-0.5 rounded leading-none ${
                                  active
                                    ? 'bg-white/25 text-white'
                                    : 'bg-white/12 text-white/80'
                                }`}
                              >
                                {opt.badge}
                              </span>
                            )}
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Fullscreen */}
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              data-tooltip={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              data-tooltip-shortcut="f"
              data-tooltip-placement="top"
              className="w-8 h-8 rounded-[8px] flex items-center justify-center hover:bg-white/15 transition-colors shrink-0"
            >
              {isFullscreen ? (
                <Minimize className="w-4 h-4" />
              ) : (
                <Maximize className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
