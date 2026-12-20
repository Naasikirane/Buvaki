import { initializeApp, getApps } from "firebase/app";
import {
  getFirestore,
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit as firestoreLimit,
  increment,
} from "firebase/firestore";
import fs from "fs";
import path from "path";

// Read Firebase configuration
let firebaseConfig: any = {};
try {
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(configPath, "utf8"));
  }
} catch (err) {
  console.warn("Could not load firebase-applet-config.json on server:", err);
}

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const serverDb = firebaseConfig.firestoreDatabaseId
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
  : getFirestore(app);

// Simple in-memory session token store for desktop/API users
export interface ApiSession {
  token: string;
  userId: string;
  username: string;
  handle: string;
  createdAt: number;
}
export const apiSessions: Map<string, ApiSession> = new Map();

export function generateToken(prefix: string = "bvk"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 10)}`;
}

export function createApiSession(user: { id: string; username: string; handle: string }): string {
  const token = generateToken("bvk_sess");
  apiSessions.set(token, {
    token,
    userId: user.id,
    username: user.username,
    handle: user.handle,
    createdAt: Date.now(),
  });
  return token;
}

export function verifyApiSession(token?: string): ApiSession | null {
  if (!token) return null;
  const clean = token.replace(/^Bearer\s+/i, "").trim();
  return apiSessions.get(clean) || null;
}

/**
 * Fetch all posts or filtered by type/sort/channel
 */
export async function fetchServerPosts(options?: {
  type?: string;
  isLong?: boolean;
  channel?: string;
  sort?: string;
  search?: string;
  limit?: number;
  offset?: number;
}) {
  try {
    const postsRef = collection(serverDb, "posts");
    const snap = await getDocs(postsRef);
    let items = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
    })) as any[];

    // Filter by type or isLong
    if (options?.isLong) {
      items = items.filter(
        (p) =>
          p.isLong === true ||
          p.type === "long" ||
          p.tags?.some((t: string) => t && t.toLowerCase().includes("longvideo")) ||
          (p.videoUrl && !p.isShort)
      );
    } else if (options?.type) {
      items = items.filter((p) => p.type === options.type);
    }

    // Filter by channel/subBuvaki
    if (options?.channel) {
      const ch = options.channel.toLowerCase();
      items = items.filter(
        (p) =>
          (p.subBuvakiName && p.subBuvakiName.toLowerCase() === ch) ||
          (p.subBuvakiId && p.subBuvakiId.toLowerCase() === ch)
      );
    }

    // Filter by search query
    if (options?.search && options.search.trim()) {
      const q = options.search.toLowerCase().trim();
      items = items.filter((p) => {
        const title = (p.title || "").toLowerCase();
        const content = (p.content || "").toLowerCase();
        const author = (p.author?.username || p.author?.handle || "").toLowerCase();
        const tags = Array.isArray(p.tags) ? p.tags.join(" ").toLowerCase() : "";
        return title.includes(q) || content.includes(q) || author.includes(q) || tags.includes(q);
      });
    }

    // Sorting
    const sort = options?.sort || "hot";
    if (sort === "new") {
      items.sort((a, b) => (b.createdAtEpoch || 0) - (a.createdAtEpoch || 0));
    } else if (sort === "top") {
      items.sort((a, b) => (b.score || 0) - (a.score || 0));
    } else if (sort === "discussed") {
      items.sort((a, b) => (b.commentCount || 0) - (a.commentCount || 0));
    } else {
      // Hot: score weighted with recency
      items.sort((a, b) => {
        const scoreA = (a.score || 0) + (a.commentCount || 0) * 2;
        const scoreB = (b.score || 0) + (b.commentCount || 0) * 2;
        return scoreB - scoreA;
      });
    }

    // Pagination
    const offset = options?.offset || 0;
    const limitCount = options?.limit || 50;
    const total = items.length;
    const paginated = items.slice(offset, offset + limitCount);

    return { total, items: paginated };
  } catch (err: any) {
    console.error("fetchServerPosts error:", err);
    return { total: 0, items: [] };
  }
}

/**
 * Fetch a single post by ID
 */
export async function fetchServerPostById(postId: string) {
  try {
    const postDoc = await getDoc(doc(serverDb, "posts", postId));
    if (!postDoc.exists()) return null;
    return { id: postDoc.id, ...postDoc.data() };
  } catch (err: any) {
    console.error(`fetchServerPostById error for ${postId}:`, err);
    return null;
  }
}

/**
 * Create or save a post
 */
export async function createServerPost(postData: any) {
  try {
    const id = postData.id || `post_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date().toISOString();
    const cleanData = {
      ...postData,
      id,
      score: postData.score || 1,
      commentCount: postData.commentCount || 0,
      createdAt: postData.createdAt || now,
      createdAtEpoch: postData.createdAtEpoch || Date.now(),
      timestamp: postData.timestamp || "Just now",
    };

    await setDoc(doc(serverDb, "posts", id), cleanData);
    return cleanData;
  } catch (err: any) {
    console.error("createServerPost error:", err);
    throw err;
  }
}

/**
 * Delete a post
 */
export async function deleteServerPost(postId: string) {
  try {
    await deleteDoc(doc(serverDb, "posts", postId));
    return true;
  } catch (err: any) {
    console.error(`deleteServerPost error for ${postId}:`, err);
    throw err;
  }
}

/**
 * Vote on a post
 */
export async function voteServerPost(postId: string, userId: string, direction: "up" | "down" | "unvote") {
  try {
    const postRef = doc(serverDb, "posts", postId);
    const postSnap = await getDoc(postRef);
    if (!postSnap.exists()) return null;

    let delta = 0;
    if (direction === "up") delta = 1;
    else if (direction === "down") delta = -1;

    await updateDoc(postRef, {
      score: increment(delta),
    });

    const updatedSnap = await getDoc(postRef);
    return { id: postId, ...updatedSnap.data() };
  } catch (err: any) {
    console.error("voteServerPost error:", err);
    throw err;
  }
}

/**
 * Fetch comments for a post
 */
export async function fetchServerComments(postId: string) {
  try {
    const commentsRef = collection(serverDb, "comments");
    const snap = await getDocs(query(commentsRef, where("postId", "==", postId)));
    const comments = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
    })) as any[];

    // Sort chronologically
    comments.sort((a, b) => (a.createdAtEpoch || 0) - (b.createdAtEpoch || 0));
    return comments;
  } catch (err: any) {
    console.error(`fetchServerComments error for post ${postId}:`, err);
    return [];
  }
}

/**
 * Add a comment to a post
 */
export async function addServerComment(postId: string, commentData: any) {
  try {
    const commentId = `comment_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const fullComment = {
      ...commentData,
      id: commentId,
      postId,
      score: 1,
      createdAt: new Date().toISOString(),
      createdAtEpoch: Date.now(),
      timestamp: "Just now",
    };

    await setDoc(doc(serverDb, "comments", commentId), fullComment);

    // Increment post commentCount
    try {
      const postRef = doc(serverDb, "posts", postId);
      await updateDoc(postRef, {
        commentCount: increment(1),
      });
    } catch (countErr) {
      console.warn("Could not update commentCount on post:", countErr);
    }

    return fullComment;
  } catch (err: any) {
    console.error("addServerComment error:", err);
    throw err;
  }
}

/**
 * Fetch all subBuvakis (channels / communities)
 */
export async function fetchServerSubBuvakis() {
  try {
    const snap = await getDocs(collection(serverDb, "subBuvakis"));
    const items = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
    })) as any[];
    return items;
  } catch (err: any) {
    console.error("fetchServerSubBuvakis error:", err);
    return [];
  }
}

/**
 * Fetch or get user profile
 */
export async function fetchServerUser(userId: string): Promise<any> {
  try {
    const userDoc = await getDoc(doc(serverDb, "users", userId));
    if (!userDoc.exists()) return null;
    return { id: userDoc.id, ...(userDoc.data() as any) };
  } catch (err: any) {
    console.error(`fetchServerUser error for ${userId}:`, err);
    return null;
  }
}

/**
 * Save user profile
 */
export async function saveServerUser(user: any) {
  try {
    await setDoc(doc(serverDb, "users", user.id), user, { merge: true });
    return user;
  } catch (err: any) {
    console.error(`saveServerUser error for ${user.id}:`, err);
    throw err;
  }
}
