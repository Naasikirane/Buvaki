import { Post } from '../types';

export const OFFLINE_LEASE_DAYS = 29;
export const OFFLINE_LEASE_MS = OFFLINE_LEASE_DAYS * 24 * 60 * 60 * 1000;

const DB_NAME = 'buvaki_offline_v1';
const DB_VERSION = 1;
const META_STORE = 'meta';
const BLOB_STORE = 'blobs';
const LAST_ONLINE_KEY = 'buvaki_last_online_v1';
export const OFFLINE_DOWNLOADS_EVENT = 'buvaki:offline-downloads-change';

export interface OfflineDownloadMeta {
  id: string;
  title: string;
  content?: string;
  duration?: string;
  authorId?: string;
  authorName?: string;
  authorHandle?: string;
  authorAvatar?: string;
  createdAt?: string;
  viewsCount?: number;
  score?: number;
  mimeType: string;
  sizeBytes: number;
  thumbnailBlob?: Blob | null;
  thumbnailUrl?: string;
  originalVideoUrl?: string;
  downloadedAt: number;
  lastVerifiedOnlineAt: number;
}

export interface OfflineLeaseStatus {
  expired: boolean;
  remainingMs: number;
  remainingDays: number;
  lastVerifiedOnlineAt: number;
}

export interface DownloadProgress {
  loaded: number;
  total: number | null;
  percent: number | null;
}

function isIndexedDbSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openOfflineDb(): Promise<IDBDatabase> {
  if (!isIndexedDbSupported()) {
    return Promise.reject(new Error('Offline storage is not supported in this browser.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(META_STORE)) {
        database.createObjectStore(META_STORE, { keyPath: 'id' });
      }
      if (!database.objectStoreNames.contains(BLOB_STORE)) {
        database.createObjectStore(BLOB_STORE);
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Failed to open offline storage.'));
    };
  });

  return dbPromise;
}

function notifyDownloadsChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(OFFLINE_DOWNLOADS_EVENT));
  } catch {
    // Ignore event dispatch failures
  }
}

export function getLastOnlineAt(): number | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(LAST_ONLINE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function setLastOnlineAt(ts: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LAST_ONLINE_KEY, String(ts));
  } catch {
    // Ignore storage errors
  }
}

export function getDownloadLeaseStatus(
  meta: Pick<OfflineDownloadMeta, 'downloadedAt' | 'lastVerifiedOnlineAt'>,
  now: number = Date.now()
): OfflineLeaseStatus {
  const verified = Math.max(meta.lastVerifiedOnlineAt || 0, meta.downloadedAt || 0);
  const elapsed = Math.max(0, now - verified);
  const remainingMs = Math.max(0, OFFLINE_LEASE_MS - elapsed);
  const remainingDays = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
  return {
    expired: elapsed >= OFFLINE_LEASE_MS,
    remainingMs,
    remainingDays,
    lastVerifiedOnlineAt: verified,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const decimals = value >= 100 || unitIndex === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(decimals)} ${units[unitIndex]}`;
}

export async function getAllOfflineDownloads(): Promise<OfflineDownloadMeta[]> {
  if (!isIndexedDbSupported()) return [];
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const store = tx.objectStore(META_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result || []) as OfflineDownloadMeta[];
        list.sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error || new Error('Failed to read offline downloads.'));
    });
  } catch {
    return [];
  }
}

export async function getOfflineDownloadMeta(
  postId: string
): Promise<OfflineDownloadMeta | null> {
  if (!postId || !isIndexedDbSupported()) return null;
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readonly');
      const req = tx.objectStore(META_STORE).get(postId);
      req.onsuccess = () => resolve((req.result as OfflineDownloadMeta) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function getOfflineVideoBlob(postId: string): Promise<Blob | null> {
  if (!postId || !isIndexedDbSupported()) return null;
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(BLOB_STORE, 'readonly');
      const req = tx.objectStore(BLOB_STORE).get(postId);
      req.onsuccess = () => {
        const result = req.result;
        resolve(result instanceof Blob ? result : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function getOfflineStorageEstimate(): Promise<{
  usage: number;
  quota: number;
} | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return null;
  }
  try {
    const estimate = await navigator.storage.estimate();
    return {
      usage: estimate.usage || 0,
      quota: estimate.quota || 0,
    };
  } catch {
    return null;
  }
}

function isSameOriginUrl(url: string): boolean {
  if (url.startsWith('/')) return true;
  if (typeof window === 'undefined') return false;
  try {
    return new URL(url).origin === window.location.origin;
  } catch {
    return false;
  }
}

function isFirebaseStorageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'firebasestorage.googleapis.com' ||
        parsed.hostname === 'storage.googleapis.com')
    );
  } catch {
    return false;
  }
}

async function fetchMediaWithProxyFallback(
  url: string,
  signal?: AbortSignal
): Promise<Response> {
  try {
    return await fetch(url, { mode: 'cors', signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (!isSameOriginUrl(url) && isFirebaseStorageUrl(url)) {
      const proxyUrl = `/api/media/offline-proxy?url=${encodeURIComponent(url)}`;
      return await fetch(proxyUrl, { signal });
    }
    throw err;
  }
}

async function fetchThumbnailBlob(url?: string): Promise<Blob | null> {
  if (!url || !url.trim()) return null;
  try {
    const res = await fetchMediaWithProxyFallback(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.type.startsWith('image/') ? blob : null;
  } catch {
    return null;
  }
}

export async function saveOfflineVideo(
  post: Post,
  onProgress?: (progress: DownloadProgress) => void,
  signal?: AbortSignal
): Promise<OfflineDownloadMeta> {
  const videoUrl = post.videoUrl?.trim();
  if (!videoUrl) {
    throw new Error('This video has no playable source to save offline.');
  }

  let response: Response;
  try {
    response = await fetchMediaWithProxyFallback(videoUrl, signal);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      'Unable to save this video for offline playback. Check your connection or video host permissions.'
    );
  }

  if (!response.ok) {
    throw new Error(`Could not download video (${response.status}).`);
  }

  const contentType = response.headers.get('Content-Type') || 'video/mp4';
  const lengthHeader = response.headers.get('Content-Length');
  const totalBytes = lengthHeader ? Number(lengthHeader) : null;
  const validTotal = totalBytes && Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : null;

  let videoBlob: Blob;
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: BlobPart[] = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(new Uint8Array(value));
        loaded += value.byteLength;
        onProgress?.({
          loaded,
          total: validTotal,
          percent: validTotal ? Math.min(99, Math.round((loaded / validTotal) * 100)) : null,
        });
      }
    }

    videoBlob = new Blob(chunks, { type: contentType.split(';')[0] || 'video/mp4' });
  } else {
    videoBlob = await response.blob();
  }

  if (videoBlob.size === 0) {
    throw new Error('Downloaded video file was empty.');
  }

  onProgress?.({ loaded: videoBlob.size, total: videoBlob.size, percent: 100 });

  const thumbnailBlob = await fetchThumbnailBlob(post.imageUrl);
  const now = Date.now();
  const createdAtRaw: unknown = post.createdAt || post.timestamp;
  const createdAtStr =
    typeof createdAtRaw === 'string'
      ? createdAtRaw
      : typeof createdAtRaw === 'number'
      ? new Date(createdAtRaw).toISOString()
      : createdAtRaw instanceof Date
      ? createdAtRaw.toISOString()
      : undefined;

  const meta: OfflineDownloadMeta = {
    id: post.id,
    title: post.title || 'Untitled video',
    content: post.content || '',
    duration: post.duration || undefined,
    authorId: post.authorId || post.author?.id || undefined,
    authorName: post.author?.username || 'Creator',
    authorHandle: post.author?.handle || '',
    authorAvatar: post.author?.avatar || '',
    createdAt: createdAtStr,
    viewsCount: typeof post.viewsCount === 'number' ? post.viewsCount : undefined,
    score: typeof post.score === 'number' ? post.score : undefined,
    mimeType: videoBlob.type || 'video/mp4',
    sizeBytes: videoBlob.size,
    thumbnailBlob,
    thumbnailUrl: post.imageUrl || undefined,
    originalVideoUrl: videoUrl,
    downloadedAt: now,
    lastVerifiedOnlineAt: now,
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).put(meta);
    tx.objectStore(BLOB_STORE).put(videoBlob, post.id);
    tx.oncomplete = () => resolve();
    tx.onerror = () =>
      reject(tx.error || new Error('Not enough browser storage space to save this video.'));
    tx.onabort = () =>
      reject(tx.error || new Error('Saving video to browser storage was interrupted.'));
  });

  setLastOnlineAt(now);
  notifyDownloadsChanged();
  return meta;
}

export async function removeOfflineDownload(postId: string): Promise<void> {
  if (!postId || !isIndexedDbSupported()) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).delete(postId);
    tx.objectStore(BLOB_STORE).delete(postId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyDownloadsChanged();
}

export async function clearAllOfflineDownloads(): Promise<void> {
  if (!isIndexedDbSupported()) return;
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([META_STORE, BLOB_STORE], 'readwrite');
    tx.objectStore(META_STORE).clear();
    tx.objectStore(BLOB_STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  notifyDownloadsChanged();
}

export async function renewAllDownloadLeases(now: number = Date.now()): Promise<number> {
  if (!isIndexedDbSupported()) return 0;
  try {
    const db = await openOfflineDb();
    const list = await getAllOfflineDownloads();
    if (list.length === 0) return 0;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(META_STORE, 'readwrite');
      const store = tx.objectStore(META_STORE);
      for (const item of list) {
        store.put({
          ...item,
          lastVerifiedOnlineAt: now,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyDownloadsChanged();
    return list.length;
  } catch {
    return 0;
  }
}

let activeVerifyPromise: Promise<boolean> | null = null;

/**
 * Performs a real, cache-bypassed network check against the app origin.
 * Only when the origin actually responds do we extend the 29-day offline playback lease.
 */
export async function verifyOnlineAndRenew(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (activeVerifyPromise) return activeVerifyPromise;

  activeVerifyPromise = (async () => {
    if (!navigator.onLine) return false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`/favicon.ico?buvaki_online_check=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) return false;
      const now = Date.now();
      setLastOnlineAt(now);
      await renewAllDownloadLeases(now);
      return true;
    } catch {
      return false;
    } finally {
      window.clearTimeout(timer);
      activeVerifyPromise = null;
    }
  })();

  return activeVerifyPromise;
}

export function offlineMetaToPost(meta: OfflineDownloadMeta): Post {
  return {
    id: meta.id,
    title: meta.title,
    content: meta.content || '',
    type: 'long',
    isLong: true,
    isShort: false,
    videoUrl: meta.originalVideoUrl || '',
    imageUrl: meta.thumbnailUrl || '',
    duration: meta.duration,
    authorId: meta.authorId || '',
    author: {
      id: meta.authorId || '',
      username: meta.authorName || 'Creator',
      handle: meta.authorHandle || '',
      avatar: meta.authorAvatar || '',
    },
    createdAt: meta.createdAt || new Date(meta.downloadedAt).toISOString(),
    timestamp: meta.createdAt || new Date(meta.downloadedAt).toISOString(),
    viewsCount: meta.viewsCount || 0,
    score: meta.score || 0,
    commentCount: 0,
    bookmarkCount: 0,
    downloadCount: 0,
    shareCount: 0,
  } as Post;
}
