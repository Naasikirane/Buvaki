import { Post } from '../types';

export interface WatchHistoryEntry {
  id: string;
  title: string;
  imageUrl?: string;
  videoUrl?: string;
  duration?: string;
  authorId?: string;
  author?: {
    id: string;
    username: string;
    handle: string;
    avatar: string;
  };
  viewsCount?: number;
  score?: number;
  timestamp?: string;
  createdAt?: string;
  createdAtEpoch?: number;
  type?: Post['type'];
  isLong?: boolean;
  tags?: string[];
  country?: string;
  language?: string;
  watchedAt: number;
}

const WATCH_HISTORY_KEY = 'buvaki_watch_history_v1';
const MAX_WATCH_HISTORY_ITEMS = 100;

function safeRead(): WatchHistoryEntry[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(WATCH_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is WatchHistoryEntry =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          item.id.length > 0 &&
          typeof item.title === 'string' &&
          typeof item.watchedAt === 'number'
      )
      .sort((a, b) => b.watchedAt - a.watchedAt)
      .slice(0, MAX_WATCH_HISTORY_ITEMS);
  } catch {
    return [];
  }
}

function safeWrite(entries: WatchHistoryEntry[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      WATCH_HISTORY_KEY,
      JSON.stringify(entries.slice(0, MAX_WATCH_HISTORY_ITEMS))
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function getWatchHistory(): WatchHistoryEntry[] {
  return safeRead();
}

export function recordWatchHistory(post: Post): void {
  if (!post || !post.id || !post.title) return;
  const entry: WatchHistoryEntry = {
    id: post.id,
    title: post.title,
    imageUrl: post.imageUrl || undefined,
    videoUrl: post.videoUrl || undefined,
    duration: post.duration || undefined,
    authorId: post.authorId || post.author?.id || undefined,
    author: post.author
      ? {
          id: post.author.id,
          username: post.author.username,
          handle: post.author.handle,
          avatar: post.author.avatar,
        }
      : undefined,
    viewsCount: typeof post.viewsCount === 'number' ? post.viewsCount : undefined,
    score: typeof post.score === 'number' ? post.score : undefined,
    timestamp: typeof post.timestamp === 'string' ? post.timestamp : undefined,
    createdAt: typeof post.createdAt === 'string' ? post.createdAt : undefined,
    createdAtEpoch: typeof post.createdAtEpoch === 'number' ? post.createdAtEpoch : undefined,
    type: post.type,
    isLong: post.isLong,
    tags: Array.isArray(post.tags) ? post.tags.slice(0, 12) : undefined,
    country: post.country || undefined,
    language: post.language || undefined,
    watchedAt: Date.now(),
  };

  const existing = safeRead().filter((item) => item.id !== post.id);
  safeWrite([entry, ...existing]);
}

export function removeWatchHistoryItem(postId: string): WatchHistoryEntry[] {
  const next = safeRead().filter((item) => item.id !== postId);
  safeWrite(next);
  return next;
}

export function clearWatchHistory(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(WATCH_HISTORY_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function historyEntryToPost(entry: WatchHistoryEntry): Post {
  return {
    id: entry.id,
    title: entry.title,
    content: '',
    imageUrl: entry.imageUrl,
    videoUrl: entry.videoUrl,
    duration: entry.duration,
    authorId: entry.authorId || entry.author?.id || '',
    author: entry.author || {
      id: entry.authorId || '',
      username: 'Creator',
      handle: '',
      avatar: '',
    },
    viewsCount: entry.viewsCount || 0,
    score: entry.score || 0,
    commentCount: 0,
    timestamp: entry.timestamp || entry.createdAt || new Date(entry.watchedAt).toISOString(),
    createdAt: entry.createdAt || new Date(entry.watchedAt).toISOString(),
    createdAtEpoch: entry.createdAtEpoch || entry.watchedAt,
    type: entry.type || 'video',
    isLong: entry.isLong ?? true,
  } as Post;
}
