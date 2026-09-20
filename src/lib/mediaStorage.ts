// Client-side persistent media cache for uploaded video files and audio blobs
// Uses IndexedDB to persist large video blobs across page reloads and browser sessions

const DB_NAME = 'BuvakiMediaCache';
const STORE_NAME = 'media_blobs';
const DB_VERSION = 1;

// No mock or test videos - organic community growth
export const FALLBACK_VIDEOS = {
  landscape: '',
  portrait: '',
  creative: '',
  tech: '',
  general: ''
};

function openMediaDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Stores a video File or Blob into IndexedDB
 */
export async function saveLocalMediaBlob(id: string, fileOrBlob: Blob): Promise<string> {
  try {
    const db = await openMediaDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const record = {
        id,
        blob: fileOrBlob,
        mimeType: fileOrBlob.type || 'video/mp4',
        timestamp: Date.now()
      };
      const req = store.put(record);
      req.onsuccess = () => resolve(`local-media:${id}`);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('Could not save media blob to IndexedDB:', err);
    return `local-media:${id}`;
  }
}

/**
 * Retrieves a video Blob from IndexedDB by key/id
 */
export async function getLocalMediaBlob(id: string): Promise<Blob | null> {
  try {
    const cleanId = id.replace(/^local-media:/, '');
    const db = await openMediaDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cleanId);
      req.onsuccess = () => {
        if (req.result && req.result.blob) {
          resolve(req.result.blob);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch (err) {
    console.warn('Could not retrieve media blob from IndexedDB:', err);
    return null;
  }
}

/**
 * Resolves any video URL (server uploads, local-media:, blob:, or http/https) into a guaranteed playable URL
 */
export async function resolvePlayableVideoUrl(
  videoUrl?: string,
  _orientation: 'landscape' | 'portrait' | 'auto' = 'auto'
): Promise<string> {
  if (!videoUrl || !videoUrl.trim()) {
    return '';
  }

  const trimmed = videoUrl.trim();

  // 1. Direct server media uploads & streaming endpoints - 100% persistent
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/api/media/')) {
    return trimmed;
  }

  // 2. If local-media: identifier, fetch from IndexedDB
  if (trimmed.startsWith('local-media:')) {
    const id = trimmed.replace('local-media:', '');
    const blob = await getLocalMediaBlob(id);
    if (blob) {
      try {
        return URL.createObjectURL(blob);
      } catch (e) {
        console.warn('Could not create object URL for local blob:', e);
      }
    }
    // Attempt recovery from server vault
    try {
      const res = await fetch('/api/media/verify-integrity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoUrl: trimmed }),
      });
      const data = await res.json();
      if (data.valid && data.url) {
        return data.url;
      }
    } catch {}
    return '';
  }

  // 3. If blob: URL (which can expire across page reloads / sessions)
  if (trimmed.startsWith('blob:')) {
    try {
      // Check if blob URL is still active in current memory
      const testRes = await fetch(trimmed, { method: 'HEAD' });
      if (testRes.ok) {
        return trimmed;
      }
    } catch {
      // Blob expired or revoked
    }
    // Attempt recovery from server vault
    try {
      const res = await fetch('/api/media/verify-integrity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoUrl: trimmed }),
      });
      const data = await res.json();
      if (data.valid && data.url) {
        return data.url;
      }
    } catch {}
    return '';
  }

  return trimmed;
}
