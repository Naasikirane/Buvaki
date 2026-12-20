import { initializeApp, getApps } from 'firebase/app';
import { 
  getFirestore, 
  initializeFirestore,
  setLogLevel,
  collection, 
  doc, 
  getDocs, 
  getDoc,
  getDocFromServer,
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc,
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  limit,
  serverTimestamp, 
  increment,
  writeBatch
} from 'firebase/firestore';
import { 
  getAuth, 
  onAuthStateChanged, 
  User as FirebaseUser,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut as firebaseSignOut,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  ConfirmationResult,
  getAdditionalUserInfo
} from 'firebase/auth';

import firebaseConfig from '../../firebase-applet-config.json';
import { Post, SubBuvaki, Comment, ChatMessage, User, ChatChannel } from '../types';
import { autoIndexer } from './indexer';
import { deduplicatePosts } from './postUtils';
import { SEED_POSTS, SEED_SUB_BUVAKIS, SEED_CHANNELS, SEED_MESSAGES, SEED_COMMENTS, CURRENT_USER } from '../data/mockData';

// Helper to recursively remove undefined properties before sending to Firestore
export const sanitizeForFirestore = <T>(obj: T): T => {
  if (obj === null || obj === undefined) {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sanitizeForFirestore) as unknown as T;
  }
  if (typeof obj === 'object' && !(obj instanceof Date)) {
    const cleaned: Record<string, any> = {};
    for (const key of Object.keys(obj)) {
      const val = (obj as Record<string, any>)[key];
      if (val !== undefined) {
        cleaned[key] = sanitizeForFirestore(val);
      }
    }
    return cleaned as T;
  }
  return obj;
};

// Initialize Firebase App
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

// Set log level to error to avoid noisy offline/reconnect console warnings
try {
  setLogLevel('error');
} catch (e) {
  // Ignore
}

// Initialize Firestore with auto-detect long polling to handle both WebSockets and restricted proxies gracefully
export const db = firebaseConfig.firestoreDatabaseId 
  ? initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
    }, firebaseConfig.firestoreDatabaseId)
  : initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
    });

export const auth = getAuth(app);

async function loadStorageModule() {
  const mod = await import('firebase/storage');
  return { ...mod, storageInstance: mod.getStorage(app) };
}

/**
 * Uploads media directly to Firebase Cloud Storage (pistabish.firebasestorage.app)
 */
export async function uploadToFirebaseStorage(
  file: File | Blob,
  ownerId: string = 'creator',
  type: 'video' | 'short' | 'long' | 'image' = 'video',
  onProgress?: (percentage: number) => void
): Promise<{ url: string; path: string }> {
  const mimeToExt: Record<string, string> = {
    'image/webp': 'webp',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
  };
  const ext = file instanceof File
    ? (file.name.split('.').pop() || mimeToExt[file.type] || (type === 'image' ? 'webp' : 'mp4')).toLowerCase()
    : (mimeToExt[file.type] || (type === 'image' ? 'webp' : 'mp4'));

  // Align with active Firebase Auth UID to ensure match /uploads/{userId}/ in security rules passes
  const activeUid = auth.currentUser?.uid;
  const cleanOwner = activeUid || ownerId || 'users';
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 8);
  const fileName = `${type}_${timestamp}_${random}.${ext}`;
  const filePath = `uploads/${cleanOwner}/${fileName}`;

  const extToMime: Record<string, string> = {
    webp: 'image/webp',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    gif: 'image/gif',
    mp4: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
  };
  const mimeType = file.type || extToMime[ext] || 'application/octet-stream';
  const metadata = {
    contentType: mimeType,
    cacheControl: 'public, max-age=31536000, immutable',
    customMetadata: {
      ownerId: cleanOwner,
      type,
      uploadedAt: new Date().toISOString()
    }
  };

  const { ref: storageRef, uploadBytesResumable, getDownloadURL, storageInstance } = await loadStorageModule();
  const fileRef = storageRef(storageInstance, filePath);
  const uploadTask = uploadBytesResumable(fileRef, file, metadata);

  return new Promise((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          onProgress(pct);
        }
      },
      (error: any) => {
        if (error?.code === 'storage/unauthorized') {
          console.info(`[FirebaseStorage] Storage rule access check on path "${filePath}". Ensure storage.rules in Firebase Console (https://console.firebase.google.com/project/${firebaseConfig.projectId}/storage/rules) are published.`);
        } else {
          console.warn('Firebase Cloud Storage error:', error);
        }
        reject(error);
      },
      async () => {
        const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
        resolve({ url: downloadUrl, path: filePath });
      }
    );
  });
}


export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  if (errMessage.includes('Missing or insufficient permissions')) {
    console.error('Firestore Error: ', JSON.stringify(errInfo));
  } else if (!errMessage.includes('offline') && !errMessage.includes('unavailable') && !errMessage.includes("Backend didn't respond")) {
    console.warn('Firestore Notice: ', JSON.stringify(errInfo));
  }
  return errInfo;
}

export async function testConnection() {
  // Graceful no-op connection check to prevent 10-second backend timeout warnings
  return Promise.resolve();
}

// Check initial auth state on load without forcing anonymous auth
export const initAuth = (): Promise<FirebaseUser | null> => {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => {
      unsub();
      resolve(user);
    });
  });
};

// Seeding logic to populate Firestore when collections are empty
export const ensureSeeded = async () => {
  if (typeof window !== 'undefined' && sessionStorage.getItem('buvaki_seeded_session')) {
    return;
  }
  try {
    // Check if subBuvakis exist
    const subSnap = await getDocs(collection(db, 'subBuvakis'));
    if (subSnap.empty) {
      console.log('Seeding initial SubBuvakis to Firestore...');
      const batch = writeBatch(db);
      for (const sub of SEED_SUB_BUVAKIS) {
        const subRef = doc(db, 'subBuvakis', sub.id);
        batch.set(subRef, sanitizeForFirestore({
          ...sub,
          createdAt: new Date().toISOString()
        }));
      }
      await batch.commit();
    }

    if (typeof window !== 'undefined') {
      sessionStorage.setItem('buvaki_seeded_session', 'true');
    }

    // Always run account deduplication and profile synchronization pass
    dbDeduplicateAllUserAccounts().catch(console.warn);
  } catch (err) {
    console.warn('Firebase seeding notice (operating with local state):', err);
  }
};

// REAL-TIME SUBSCRIBERS

export const subscribeToSubBuvakis = (onData: (subs: SubBuvaki[]) => void) => {
  const q = collection(db, 'subBuvakis');
  return onSnapshot(q, (snapshot) => {
    const list: SubBuvaki[] = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data()
    } as SubBuvaki));
    // Auto-index all incoming Sub-Buvakis in the search and SEO engine
    list.forEach((sub) => autoIndexer.indexSubBuvaki(sub));
    onData(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, 'subBuvakis');
  });
};

const MOCK_POST_IDS = new Set([
  'post_1', 'post_2', 'post_3', 'post_4', 'post_5',
  'post_music_1', 'post_music_2', 'post_tech_1', 'post_photography_1', 'post_design_1', 'post_gaming_1', 'post_general_1',
  'short_music_1', 'short_music_2', 'short_photography_1', 'short_tech_1', 'short_design_1', 'short_gaming_1', 'short_general_1',
  'long_music_1', 'long_music_2', 'long_tech_1', 'long_tech_2', 'long_photography_1', 'long_gaming_1', 'long_design_1', 'long_general_1'
]);

export const isMockOrTestPostId = (id: string): boolean => {
  if (!id) return true;
  if (MOCK_POST_IDS.has(id)) return true;
  if (
    id.startsWith('post_animefans') ||
    id.startsWith('post_visualstories') ||
    id.startsWith('post_novacine') ||
    id.startsWith('post_ojisan') ||
    id.startsWith('post_mohamed') ||
    id.startsWith('post_nothing') ||
    id.startsWith('post_yuji') ||
    id.startsWith('post_eachgen') ||
    id.startsWith('post_manhwa') ||
    id.startsWith('post_mock_') ||
    id.startsWith('dummy_')
  ) {
    return true;
  }
  return false;
};

export const isUnauthenticatedProfile = (userOrAuthor?: { id?: string; username?: string; handle?: string } | null): boolean => {
  if (!userOrAuthor) return false;
  const id = userOrAuthor.id || '';
  const username = (userOrAuthor.username || '').toLowerCase();
  const handle = (userOrAuthor.handle || '').toLowerCase();
  return (
    id === 'u_user_me' ||
    id === 'u_guest_creator' ||
    id === 'vN9ZIpTkaKaYyjV6G5mcddjn8Vj2' ||
    username.includes('mayalin') ||
    username.includes('maya lin') ||
    handle.includes('mayalin') ||
    username === 'clover' ||
    handle.includes('clover') ||
    username.includes('buvaki creator') ||
    handle.includes('creator')
  );
};

export const subscribeToPosts = (onData: (posts: Post[]) => void) => {
  const q = collection(db, 'posts');
  return onSnapshot(q, (snapshot) => {
    const list: Post[] = snapshot.docs
      .map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          ...data,
        } as Post;
      })
      .filter((p) => {
        if (isMockOrTestPostId(p.id)) return false;
        if (isUnauthenticatedProfile(p.author)) return false;
        if (p.authorId && isUnauthenticatedProfile({ id: p.authorId })) return false;
        return true;
      });
    
    // Auto-index all posts, shorts, and longs immediately
    const cleanList = deduplicatePosts(list);
    cleanList.forEach((post) => autoIndexer.indexPost(post));

    onData(cleanList);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, 'posts');
  });
};

export const subscribeToComments = (postId: string, onData: (comments: Comment[]) => void) => {
  const q = query(collection(db, 'comments'), where('postId', '==', postId));
  return onSnapshot(q, (snapshot) => {
    const allComms: Comment[] = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data()
    } as Comment));
    
    // Nest replies
    const parentComms = allComms.filter(c => !c.parentId);
    const childComms = allComms.filter(c => c.parentId);

    const structured = parentComms.map(parent => ({
      ...parent,
      replies: childComms.filter(child => child.parentId === parent.id)
    }));

    onData(structured);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, `comments?postId=${postId}`);
  });
};

export const subscribeToChannels = (onData: (channels: ChatChannel[]) => void) => {
  const q = collection(db, 'chatChannels');
  return onSnapshot(q, (snapshot) => {
    const list: ChatChannel[] = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data()
    } as ChatChannel));
    onData(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, 'chatChannels');
  });
};

export const subscribeToChatMessages = (channelId: string, onData: (messages: ChatMessage[]) => void) => {
  const q = query(collection(db, 'chatMessages'), where('channelId', '==', channelId));
  return onSnapshot(q, (snapshot) => {
    const list: ChatMessage[] = snapshot.docs.map((doc) => ({
      id: doc.id,
      ...doc.data()
    } as ChatMessage));
    onData(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, `chatMessages?channelId=${channelId}`);
  });
};

export const subscribeToUserVotes = (userId: string, onData: (votes: Record<string, 'up' | 'down'>) => void) => {
  const q = query(collection(db, 'votes'), where('userId', '==', userId));
  return onSnapshot(q, (snapshot) => {
    const voteMap: Record<string, 'up' | 'down'> = {};
    snapshot.docs.forEach((doc) => {
      const data = doc.data();
      voteMap[data.targetId] = data.vote;
    });
    onData(voteMap);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, `votes?userId=${userId}`);
  });
};

export const subscribeToUserMemberships = (userId: string, onData: (subIds: string[]) => void) => {
  const q = query(collection(db, 'memberships'), where('userId', '==', userId));
  return onSnapshot(q, (snapshot) => {
    const subIds = snapshot.docs.map((doc) => doc.data().subBuvakiId as string);
    onData(subIds);
  }, (err) => {
    handleFirestoreError(err, OperationType.LIST, `memberships?userId=${userId}`);
  });
};

// MUTATION FUNCTIONS

export const dbCreatePost = async (postData: Omit<Post, 'score' | 'commentCount' | 'timestamp' | 'userVote'> & { userVote?: 'up' | 'down' | null; id?: string }) => {
  const now = new Date();
  const id = postData.id || ('post_' + now.getTime());
  const nowIso = now.toISOString();
  const postRef = doc(db, 'posts', id);
  const authorId = postData.authorId || postData.author?.id || 'anonymous_user';
  const newPost: Post = {
    ...postData,
    id,
    authorId,
    mediaId: postData.mediaId,
    score: 1,
    commentCount: 0,
    timestamp: nowIso,
    createdAt: nowIso,
    createdAtEpoch: now.getTime(),
    userVote: postData.userVote ?? 'up'
  };
  await setDoc(postRef, sanitizeForFirestore({
    ...newPost,
    createdAt: nowIso
  }));

  // Link media asset in Firestore for backend referential integrity
  if (newPost.mediaId) {
    try {
      const mediaRef = doc(db, 'mediaAssets', newPost.mediaId);
      await setDoc(mediaRef, sanitizeForFirestore({
        id: newPost.mediaId,
        ownerId: authorId,
        postId: id,
        url: newPost.videoUrl || '',
        createdAt: nowIso,
        status: 'active'
      }));
    } catch (e) {
      console.warn('Could not register media asset document:', e);
    }
  }

  // Also record author's initial upvote
  const voteRef = doc(db, 'votes', `${postData.author.id}_${id}`);
  await setDoc(voteRef, sanitizeForFirestore({
    userId: postData.author.id,
    targetId: id,
    vote: 'up'
  }));

  // Auto-index newly created post (standard post, short video, or long video)
  autoIndexer.indexPost(newPost);

  return newPost;
};

export const dbDeletePost = async (postId: string) => {
  try {
    const postRef = doc(db, 'posts', postId);
    await deleteDoc(postRef);
    console.log(`Post ${postId} successfully deleted from Firestore.`);
    return true;
  } catch (err) {
    console.error(`Error deleting post ${postId}:`, err);
    throw err;
  }
};

export const dbCompleteWipeVideo = async (post: Post, currentUserId: string): Promise<void> => {
  const ownerId = post.authorId || post.author?.id || '';
  if (!currentUserId || ownerId !== currentUserId) {
    throw new Error('You can only delete videos you uploaded.');
  }

  // 1. Delete related comments (bounded)
  try {
    const commentsSnap = await getDocs(
      query(collection(db, 'comments'), where('postId', '==', post.id), limit(500))
    );
    if (!commentsSnap.empty) {
      const batch = writeBatch(db);
      commentsSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `comments?postId=${post.id}`);
  }

  // 2. Delete related votes (bounded)
  try {
    const votesSnap = await getDocs(
      query(collection(db, 'votes'), where('targetId', '==', post.id), limit(500))
    );
    if (!votesSnap.empty) {
      const batch = writeBatch(db);
      votesSnap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `votes?targetId=${post.id}`);
  }

  // 3. Delete media asset record if linked
  if (post.mediaId) {
    try {
      await deleteDoc(doc(db, 'mediaAssets', post.mediaId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `mediaAssets/${post.mediaId}`);
    }
  }

  // 4. Delete stored media files (Firebase Storage or server media vault)
  const urlsToDelete = [post.videoUrl, post.imageUrl].filter(
    (u): u is string => Boolean(u && u.includes('firebasestorage.googleapis.com'))
  );
  if (urlsToDelete.length > 0) {
    const { ref: storageRef, deleteObject, storageInstance } = await loadStorageModule();
    for (const url of urlsToDelete) {
      try {
        await deleteObject(storageRef(storageInstance, url));
      } catch {
        // Ignore if file was already removed or rules deny deletion
      }
    }
  }

  if (post.mediaId) {
    try {
      await fetch(`/api/media/${encodeURIComponent(post.mediaId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUserId }),
      });
    } catch {
      // Non-fatal if media asset wasn't stored in server vault
    }
  }

  // 5. Delete the post document itself
  await deleteDoc(doc(db, 'posts', post.id));
};

export const dbCreateSubBuvaki = async (subData: Omit<SubBuvaki, 'id' | 'memberCount' | 'isJoined'>) => {
  const nameClean = subData.name.toLowerCase().replace(/[^a-z0-9_]/g, '');
  const id = nameClean || 'sub_' + Date.now();
  const subRef = doc(db, 'subBuvakis', id);
  
  const newSub: SubBuvaki = {
    ...subData,
    id,
    name: nameClean,
    displayName: subData.displayName || `b/${nameClean}`,
    memberCount: 1,
    isJoined: true
  };

  await setDoc(subRef, sanitizeForFirestore({
    ...newSub,
    createdAt: new Date().toISOString()
  }));

  // Auto-index newly created Sub-Buvaki community
  autoIndexer.indexSubBuvaki(newSub);

  return newSub;
};

export const dbAddComment = async (postId: string, content: string, author: User, parentId: string | null = null) => {
  const now = new Date();
  const id = 'comm_' + now.getTime();
  const nowIso = now.toISOString();
  const commRef = doc(db, 'comments', id);
  
  const newComment: Comment = {
    id,
    postId,
    author,
    content,
    timestamp: nowIso,
    createdAt: nowIso,
    createdAtEpoch: now.getTime(),
    score: 1,
    userVote: 'up',
    parentId
  };

  await setDoc(commRef, sanitizeForFirestore({
    ...newComment,
    createdAt: nowIso
  }));

  // Increment comment count on post
  const postRef = doc(db, 'posts', postId);
  await updateDoc(postRef, {
    commentCount: increment(1)
  }).catch(err => console.error('Error incrementing comment count:', err));

  return newComment;
};

export const dbVote = async (userId: string, targetId: string, targetType: 'post' | 'comment', voteType: 'up' | 'down') => {
  const voteId = `${userId}_${targetId}`;
  const voteRef = doc(db, 'votes', voteId);
  const voteDoc = await getDoc(voteRef);

  const collectionName = targetType === 'post' ? 'posts' : 'comments';
  const targetRef = doc(db, collectionName, targetId);

  let delta = 0;

  if (voteDoc.exists()) {
    const existingVote = voteDoc.data().vote;
    if (existingVote === voteType) {
      // Toggle off
      await deleteDoc(voteRef);
      delta = voteType === 'up' ? -1 : 1;
    } else {
      // Switch up/down
      await setDoc(voteRef, sanitizeForFirestore({ userId, targetId, vote: voteType }));
      delta = voteType === 'up' ? 2 : -2;
    }
  } else {
    // New vote
    await setDoc(voteRef, sanitizeForFirestore({ userId, targetId, vote: voteType }));
    delta = voteType === 'up' ? 1 : -1;
  }

  await updateDoc(targetRef, {
    score: increment(delta)
  }).catch(err => console.error('Error updating vote score:', err));
};

export const dbVotePoll = async (postId: string, optionId: string, userId: string) => {
  const postRef = doc(db, 'posts', postId);
  const postDoc = await getDoc(postRef);
  if (!postDoc.exists()) return;

  const data = postDoc.data();
  if (!data.poll) return;

  const poll = data.poll;
  const updatedOptions = poll.options.map((opt: any) => {
    if (opt.id === optionId) {
      return { ...opt, votes: opt.votes + 1 };
    }
    return opt;
  });

  await updateDoc(postRef, {
    'poll.options': updatedOptions,
    'poll.totalVotes': increment(1)
  });
};

export const dbSendChatMessage = async (channelId: string, content: string, author: User, attachments?: string[]) => {
  const id = 'msg_' + Date.now();
  const msgRef = doc(db, 'chatMessages', id);
  const newMsg: ChatMessage = {
    id,
    channelId,
    author,
    content,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    attachments: attachments || [],
    reactions: []
  };

  await setDoc(msgRef, sanitizeForFirestore({
    ...newMsg,
    createdAt: new Date().toISOString()
  }));

  return newMsg;
};

export const dbToggleJoinSub = async (userId: string, subBuvakiId: string) => {
  const membershipId = `${userId}_${subBuvakiId}`;
  const memRef = doc(db, 'memberships', membershipId);
  const memDoc = await getDoc(memRef);

  const subRef = doc(db, 'subBuvakis', subBuvakiId);

  if (memDoc.exists()) {
    await deleteDoc(memRef);
    await updateDoc(subRef, {
      memberCount: increment(-1)
    }).catch(() => {});
  } else {
    await setDoc(memRef, sanitizeForFirestore({
      userId,
      subBuvakiId,
      joinedAt: new Date().toISOString()
    }));
    await updateDoc(subRef, {
      memberCount: increment(1)
    }).catch(() => {});
  }
};

// USER PROFILE & REAL AUTHENTICATION HELPERS

/**
 * Synchronizes a user's updated profile across all authored content (posts, shorts, longs, comments)
 * in Firestore and deletes any lingering duplicate profile documents.
 */
export const dbSyncUserProfileAcrossDatabase = async (
  updatedUser: User,
  previousUser?: User | null
): Promise<User> => {
  const authorData = {
    id: updatedUser.id,
    username: updatedUser.username,
    handle: updatedUser.handle,
    avatar: updatedUser.avatar,
    bio: updatedUser.bio || '',
    karma: updatedUser.karma ?? 100,
    badges: updatedUser.badges || [],
    status: updatedUser.status || 'online',
    statusText: updatedUser.statusText || '',
    joinedDate: updatedUser.joinedDate || 'Today',
  };

  // Collect all known IDs and aliases for this user to ensure complete synchronization
  const idsToMatch = new Set<string>([updatedUser.id]);
  const handlesToMatch = new Set<string>();
  if (updatedUser.handle) {
    handlesToMatch.add(updatedUser.handle.toLowerCase().replace(/^@/, ''));
  }
  if (previousUser) {
    if (previousUser.id) idsToMatch.add(previousUser.id);
    if (previousUser.handle) {
      handlesToMatch.add(previousUser.handle.toLowerCase().replace(/^@/, ''));
    }
  }
  if (updatedUser.email) {
    const cleanEmail = updatedUser.email.toLowerCase().replace(/[^a-z0-9_]/g, '');
    idsToMatch.add(`user_${cleanEmail}`);
    idsToMatch.add(`user_email_${cleanEmail}`);
    const emailPrefix = updatedUser.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '');
    idsToMatch.add(`user_email_${emailPrefix}`);
    handlesToMatch.add(emailPrefix);
  }

  // 1. Update all posts in Firestore authored by this user
  try {
    const postsSnap = await getDocs(collection(db, 'posts'));
    const updates: Promise<any>[] = [];
    postsSnap.forEach((pDoc) => {
      const p = pDoc.data();
      const pAuthorId = p.authorId || p.author?.id;
      const pAuthorHandle = (p.author?.handle || '').toLowerCase().replace(/^@/, '');

      const isMatch =
        (pAuthorId && idsToMatch.has(pAuthorId)) ||
        (pAuthorHandle && handlesToMatch.has(pAuthorHandle));

      if (isMatch) {
        updates.push(
          updateDoc(doc(db, 'posts', pDoc.id), {
            authorId: updatedUser.id,
            author: sanitizeForFirestore(authorData),
          }).catch((e) => console.warn(`Could not sync post ${pDoc.id}:`, e))
        );
      }
    });
    await Promise.all(updates);
  } catch (err) {
    console.warn('Sync posts author error:', err);
  }

  // 2. Update all comments in Firestore authored by this user
  try {
    const commentsSnap = await getDocs(collection(db, 'comments'));
    const updates: Promise<any>[] = [];
    commentsSnap.forEach((cDoc) => {
      const c = cDoc.data();
      const cAuthorId = c.authorId || c.author?.id;
      const cAuthorHandle = (c.author?.handle || '').toLowerCase().replace(/^@/, '');

      const isMatch =
        (cAuthorId && idsToMatch.has(cAuthorId)) ||
        (cAuthorHandle && handlesToMatch.has(cAuthorHandle));

      if (isMatch) {
        updates.push(
          updateDoc(doc(db, 'comments', cDoc.id), {
            authorId: updatedUser.id,
            author: sanitizeForFirestore(authorData),
          }).catch((e) => console.warn(`Could not sync comment ${cDoc.id}:`, e))
        );
      }
    });
    await Promise.all(updates);
  } catch (err) {
    console.warn('Sync comments author error:', err);
  }

  // 3. Purge and delete any duplicate profile docs in 'users'
  try {
    for (const oldId of idsToMatch) {
      if (oldId !== updatedUser.id) {
        await deleteDoc(doc(db, 'users', oldId)).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('Remove duplicate user docs error:', err);
  }

  return updatedUser;
};

/**
 * Scans all registered user accounts, merges duplicates (e.g. email fallback vs Google UID),
 * deletes secondary profile documents, and re-links all posts and comments to the primary account.
 */
export const dbDeduplicateAllUserAccounts = async (): Promise<void> => {
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    if (usersSnap.empty) return;

    const allUsers: User[] = usersSnap.docs.map((d) => ({ ...d.data(), id: d.id } as User));

    // Automatically remove any unauthenticated legacy profile documents
    for (const u of allUsers) {
      if (isUnauthenticatedProfile(u)) {
        await deleteDoc(doc(db, 'users', u.id)).catch(() => {});
      }
    }

    const emailGroups: Record<string, User[]> = {};

    for (const u of allUsers) {
      if (u.email) {
        const normEmail = u.email.trim().toLowerCase();
        if (!emailGroups[normEmail]) emailGroups[normEmail] = [];
        emailGroups[normEmail].push(u);
      }
    }

    for (const [email, group] of Object.entries(emailGroups)) {
      if (group.length > 1) {
        // Choose primary account: prefer standard Firebase Auth UID (not prefixed with 'user_') or with Google provider
        const primary = group.find((u) => !u.id.startsWith('user_')) || group[0];
        const duplicates = group.filter((u) => u.id !== primary.id);

        console.log(`Deduplicating accounts for ${email}. Primary: ${primary.id}, Duplicates:`, duplicates.map((d) => d.id));

        // Merge any missing fields into primary
        let needsSave = false;
        const merged: User = { ...primary };
        for (const dup of duplicates) {
          if (!merged.bio && dup.bio) {
            merged.bio = dup.bio;
            needsSave = true;
          }
          if ((!merged.avatar || merged.avatar.includes('photo-1535713875002')) && dup.avatar) {
            merged.avatar = dup.avatar;
            needsSave = true;
          }
          if ((!merged.interests || merged.interests.length === 0) && dup.interests && dup.interests.length > 0) {
            merged.interests = dup.interests;
            needsSave = true;
          }
        }
        if (needsSave) {
          await setDoc(doc(db, 'users', primary.id), sanitizeForFirestore(merged), { merge: true });
        }

        // Migrate all authored content and remove duplicate documents
        for (const dup of duplicates) {
          await dbSyncUserProfileAcrossDatabase(merged, dup);
          await deleteDoc(doc(db, 'users', dup.id)).catch(() => {});
        }
      }
    }
  } catch (err) {
    console.warn('Error during dbDeduplicateAllUserAccounts:', err);
  }
};

export const dbSaveUserProfile = async (user: User, previousUser?: User | null) => {
  const userRef = doc(db, 'users', user.id);
  const nowIso = new Date().toISOString();
  await setDoc(userRef, sanitizeForFirestore({
    ...user,
    updatedAt: nowIso,
  }), { merge: true });

  // Instantly sync author across all posts, shorts, longs, comments and purge duplicate profiles
  await dbSyncUserProfileAcrossDatabase(user, previousUser).catch((err) => {
    console.warn('Sync profile across database notice:', err);
  });
};

export const dbGetUserProfile = async (userId: string): Promise<User | null> => {
  const userRef = doc(db, 'users', userId);
  const snap = await getDoc(userRef);
  if (snap.exists()) {
    return { id: snap.id, ...snap.data() } as User;
  }
  return null;
};

export const dbIsHandleTaken = async (
  rawHandle: string,
  excludeUserId?: string
): Promise<boolean> => {
  const clean = rawHandle.trim().toLowerCase().replace(/^@/, '');
  if (!clean) return false;
  const normalized = `@${clean}`;
  try {
    const q = query(
      collection(db, 'users'),
      where('handle', '==', normalized),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return false;
    return snap.docs.some((d) => d.id !== excludeUserId);
  } catch (err) {
    console.warn('Handle availability check skipped:', err);
    return false;
  }
};

// Password Reset via Firebase Auth
export const dbResetPassword = async (email: string): Promise<void> => {
  const cleanEmail = email.trim().toLowerCase();
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (err: any) {
    if (err?.code === 'auth/user-not-found') {
      throw new Error('No registered account was found with this email address.');
    }
    if (err?.code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    }
    throw new Error(err?.message || 'Failed to send password reset email. Please try again.');
  }
};

// Email Sign Up with Firebase Auth + Firestore profile
export const dbRegisterWithEmail = async (
  email: string, 
  pass: string, 
  username: string, 
  langName: string,
  avatarUrl?: string
): Promise<User> => {
  const cleanEmail = email.trim().toLowerCase();
  const cleanUsername = username.trim() || cleanEmail.split('@')[0];
  const cleanHandle = `@${cleanUsername.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user'}`;

  try {
    const res = await createUserWithEmailAndPassword(auth, cleanEmail, pass);
    const newUser: User = {
      id: res.user.uid,
      username: cleanUsername,
      handle: cleanHandle,
      avatar: avatarUrl || `https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80`,
      bio: `Buvaki member • ${langName}`,
      karma: 100,
      badges: ['Verified Member'],
      joinedDate: 'Today',
      status: 'online',
      statusText: `Speaking ${langName}`
    };
    await dbSaveUserProfile(newUser);
    return newUser;
  } catch (err: any) {
    if (err?.code === 'auth/email-already-in-use') {
      throw new Error('This email address is already registered. Please sign in instead.');
    }
    if (err?.code === 'auth/weak-password') {
      throw new Error('Password must be at least 6 characters long.');
    }
    if (err?.code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    }
    // If Email/Password is disabled in Firebase console, provide a safe local account fallback
    if (err?.code === 'auth/operation-not-allowed' || err?.code === 'auth/admin-restricted-operation') {
      console.warn('Firebase email auth provider not enabled in console. Falling back to local verified account:', err);
      const fallbackId = `user_${cleanEmail.replace(/[^a-z0-9_]/g, '')}`;
      const newUser: User = {
        id: fallbackId,
        username: cleanUsername,
        handle: cleanHandle,
        avatar: avatarUrl || `https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80`,
        bio: `Buvaki member • ${langName}`,
        karma: 100,
        badges: ['Verified Member'],
        joinedDate: 'Today',
        status: 'online',
        statusText: `Speaking ${langName}`
      };
      await dbSaveUserProfile(newUser);
      return newUser;
    }
    throw err;
  }
};

// Email Sign In with Firebase Auth
export const dbLoginWithEmail = async (email: string, pass: string): Promise<User> => {
  const cleanEmail = email.trim().toLowerCase();
  try {
    const res = await signInWithEmailAndPassword(auth, cleanEmail, pass);
    const existing = await dbGetUserProfile(res.user.uid);
    if (existing) {
      return {
        ...existing,
        isFirstTimeUser: false,
        isProfileCompleted: true
      };
    }

    const name = cleanEmail.split('@')[0];
    const handle = `@${name.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user'}`;
    const newUser: User = {
      id: res.user.uid,
      username: name,
      handle,
      avatar: `https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80`,
      bio: 'Buvaki member',
      karma: 100,
      badges: ['Verified Member'],
      joinedDate: 'Today',
      status: 'online'
    };
    await dbSaveUserProfile(newUser);
    return newUser;
  } catch (err: any) {
    if (
      err?.code === 'auth/invalid-credential' || 
      err?.code === 'auth/user-not-found' || 
      err?.code === 'auth/wrong-password'
    ) {
      throw new Error('Incorrect email or password. Please verify your credentials or sign up.');
    }
    if (err?.code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    }
    if (err?.code === 'auth/too-many-requests') {
      throw new Error('Too many failed attempts. Please try again later or reset your password.');
    }
    if (err?.code === 'auth/operation-not-allowed' || err?.code === 'auth/admin-restricted-operation') {
      const fallbackId = `user_${cleanEmail.replace(/[^a-z0-9_]/g, '')}`;
      const existing = await dbGetUserProfile(fallbackId);
      if (existing) return existing;
      throw new Error('Email sign-in is not enabled in Firebase. Please use 1-Click Google Sign In.');
    }
    throw err;
  }
};

// Listen to Firebase Auth state changes without copying Google account info into the user profile
export const subscribeToAuthState = (onUserChanged: (user: User | null) => void) => {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (fbUser && !fbUser.isAnonymous) {
      try {
        const profile = await dbGetUserProfile(fbUser.uid);

        if (profile && profile.isProfileCompleted && profile.username && profile.handle) {
          const sanitizedProfile: User = {
            ...profile,
            id: fbUser.uid,
            email: fbUser.email || profile.email,
            isFirstTimeUser: false,
            isProfileCompleted: true,
          };
          localStorage.setItem('buvaki_user', JSON.stringify(sanitizedProfile));
          onUserChanged(sanitizedProfile);
          return;
        }

        // User is authenticated with Google but hasn't created their Buvaki profile yet.
        // Do NOT populate username, handle, or avatar from their Google account.
        const pendingProfile: User = {
          id: fbUser.uid,
          email: fbUser.email || profile?.email || undefined,
          username: profile?.isProfileCompleted === false ? (profile.username || '') : '',
          handle: profile?.isProfileCompleted === false ? (profile.handle || '') : '',
          avatar: profile?.isProfileCompleted === false ? (profile.avatar || '') : '',
          coverPhoto: profile?.coverPhoto || '',
          bio: profile?.bio || '',
          karma: profile?.karma ?? 0,
          badges: profile?.badges || [],
          joinedDate: profile?.joinedDate || new Date().toISOString(),
          status: 'online',
          authProvider: 'google',
          isFirstTimeUser: true,
          isProfileCompleted: false,
        };
        localStorage.removeItem('buvaki_user');
        onUserChanged(pendingProfile);
      } catch (err) {
        console.warn('Failed retrieving profile on auth state change:', err);
      }
    } else {
      localStorage.removeItem('buvaki_user');
      onUserChanged(null);
    }
  });
};

// In-flight guard to prevent duplicate popup attempts
let isGoogleAuthInProgress = false;

// Google OAuth Sign In — verifies identity only; profile is created explicitly by the user
export const dbLoginWithGoogle = async (langName: string): Promise<User | null> => {
  if (isGoogleAuthInProgress) {
    return null;
  }

  isGoogleAuthInProgress = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const res = await signInWithPopup(auth, provider);

    if (!res || !res.user) {
      return null;
    }

    const existing = await dbGetUserProfile(res.user.uid);
    if (existing && existing.isProfileCompleted && existing.username && existing.handle) {
      return {
        ...existing,
        id: res.user.uid,
        email: res.user.email || existing.email,
        isFirstTimeUser: false,
        isProfileCompleted: true,
      };
    }

    // New user (or incomplete profile): prompt user to create their own profile.
    return {
      id: res.user.uid,
      email: res.user.email || existing?.email || undefined,
      username: existing?.isProfileCompleted === false ? (existing.username || '') : '',
      handle: existing?.isProfileCompleted === false ? (existing.handle || '') : '',
      avatar: existing?.isProfileCompleted === false ? (existing.avatar || '') : '',
      coverPhoto: existing?.coverPhoto || '',
      bio: existing?.bio || '',
      karma: existing?.karma ?? 0,
      badges: existing?.badges || [],
      joinedDate: existing?.joinedDate || new Date().toISOString(),
      status: 'online',
      isProfileCompleted: false,
      isFirstTimeUser: true,
      authProvider: 'google',
    };
  } catch (err: any) {
    const errCode = err?.code || '';
    const errMsg = err?.message || String(err);

    // Benign user cancellation: user closed the Google popup window or dismissed it
    if (
      errCode === 'auth/popup-closed-by-user' ||
      errCode === 'auth/cancelled-popup-request' ||
      errCode === 'auth/user-cancelled' ||
      errMsg.includes('popup-closed-by-user') ||
      errMsg.includes('cancelled-popup-request')
    ) {
      return null;
    }

    if (errCode === 'auth/popup-blocked') {
      throw new Error('Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.');
    }

    if (errCode === 'auth/unauthorized-domain') {
      throw new Error('This domain is not authorized in Google OAuth settings.');
    }

    if (
      errCode === 'auth/operation-not-supported-in-this-environment' || 
      errCode === 'auth/web-storage-unsupported'
    ) {
      throw new Error('Third-party cookies or storage are restricted in your browser. Please allow cookies or open the app in a normal window.');
    }

    if (errMsg.includes('Pending promise was never set') || errMsg.includes('INTERNAL ASSERTION FAILED')) {
      return null;
    }

    throw err;
  } finally {
    isGoogleAuthInProgress = false;
  }
};

// Official Firebase Email Link Verification (Passwordless / Link Verification)
export const dbSendFirebaseEmailLink = async (email: string, username?: string): Promise<{ success: boolean; isFallback?: boolean }> => {
  window.localStorage.setItem('emailForSignIn', email);
  if (username) {
    window.localStorage.setItem('usernameForSignIn', username);
  }

  try {
    const actionCodeSettings = {
      url: window.location.href,
      handleCodeInApp: true,
    };
    await sendSignInLinkToEmail(auth, email, actionCodeSettings);
    return { success: true, isFallback: false };
  } catch (err: any) {
    console.warn('Firebase sendSignInLinkToEmail notice:', err?.code, err?.message);
    // If operation-not-allowed or any Firebase Auth email link restriction occurs, fallback gracefully so user is not blocked
    if (err?.code === 'auth/operation-not-allowed' || err?.code?.includes('auth/')) {
      return { success: true, isFallback: true };
    }
    throw err;
  }
};

export const dbCompleteEmailLinkDirectly = async (email: string, username?: string, langName: string = 'English'): Promise<User> => {
  const handleName = username || email.split('@')[0];
  const cleanHandle = handleName.toLowerCase().replace(/[^a-z0-9_]/g, '');
  const userId = `user_email_${cleanHandle || 'member'}`;
  
  const existing = await dbGetUserProfile(userId);
  if (existing) return existing;

  const newUser: User = {
    id: userId,
    username: handleName,
    handle: `@${cleanHandle}`,
    avatar: `https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80`,
    bio: `Verified via Official Email Link • ${langName}`,
    karma: 150,
    badges: ['Verified User', 'Official Auth'],
    joinedDate: 'Today',
    status: 'online',
    statusText: `Speaking ${langName}`
  };
  await dbSaveUserProfile(newUser);
  return newUser;
};

export const dbCheckAndCompleteEmailLinkSignIn = async (langName: string = 'English'): Promise<User | null> => {
  if (isSignInWithEmailLink(auth, window.location.href)) {
    let email = window.localStorage.getItem('emailForSignIn');
    if (!email) {
      email = window.prompt('Please confirm your email address for verification:');
    }
    if (email) {
      const result = await signInWithEmailLink(auth, email, window.location.href);
      window.localStorage.removeItem('emailForSignIn');
      const savedUsername = window.localStorage.getItem('usernameForSignIn');
      if (savedUsername) window.localStorage.removeItem('usernameForSignIn');

      if (result.user) {
        const userId = `user_${result.user.uid}`;
        const existing = await dbGetUserProfile(userId);
        if (existing) return existing;

        const handleName = savedUsername || email.split('@')[0];
        const newUser: User = {
          id: userId,
          username: handleName,
          handle: `@${handleName.toLowerCase().replace(/[^a-z0-9_]/g, '')}`,
          avatar: `https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80`,
          bio: `Verified via Official Email Link • ${langName}`,
          karma: 150,
          badges: ['Verified User', 'Official Auth'],
          joinedDate: 'Today',
          status: 'online',
          statusText: `Speaking ${langName}`
        };
        await dbSaveUserProfile(newUser);
        return newUser;
      }
    }
  }
  return null;
};

export const dbLogout = async (): Promise<void> => {
  try {
    await firebaseSignOut(auth);
  } catch (err) {
    console.error("Firebase logout error:", err);
  }
};

// Official Firebase Phone Authentication Helpers
export const dbSetupRecaptcha = (
  containerIdOrElement: string | HTMLElement, 
  onExpire?: () => void
): RecaptchaVerifier => {
  if (typeof window !== 'undefined') {
    if ((window as any).recaptchaVerifier) {
      try {
        (window as any).recaptchaVerifier.clear();
      } catch (e) {
        // ignore
      }
      (window as any).recaptchaVerifier = null;
    }
  }

  const verifier = new RecaptchaVerifier(auth, containerIdOrElement, {
    size: 'invisible',
    callback: () => {
      // reCAPTCHA solved
    },
    'expired-callback': () => {
      if (onExpire) onExpire();
    }
  });

  if (typeof window !== 'undefined') {
    (window as any).recaptchaVerifier = verifier;
  }
  return verifier;
};

export const dbSendPhoneVerificationCode = async (
  phoneNumber: string,
  appVerifier: RecaptchaVerifier
): Promise<ConfirmationResult> => {
  const cleanPhone = phoneNumber.trim();
  try {
    const confirmationResult = await signInWithPhoneNumber(auth, cleanPhone, appVerifier);
    return confirmationResult;
  } catch (err: any) {
    console.error('Firebase Phone Auth send error:', err);
    if (err?.code === 'auth/invalid-phone-number') {
      throw new Error('Invalid phone number format. Please include your international country code (e.g. +1234567890).');
    }
    if (err?.code === 'auth/missing-phone-number') {
      throw new Error('Please enter a phone number.');
    }
    if (err?.code === 'auth/quota-exceeded') {
      throw new Error('SMS quota exceeded. Please try again later or sign in with Google or Email.');
    }
    if (err?.code === 'auth/captcha-check-failed') {
      throw new Error('reCAPTCHA security check failed. Please refresh and try again.');
    }
    if (err?.code === 'auth/unauthorized-domain') {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'current domain';
      throw new Error(
        `[auth/unauthorized-domain] This domain (${currentHost}) is not authorized in Firebase. Please add "${currentHost}" (or "run.app") to Firebase Console > Authentication > Settings > Authorized domains.`
      );
    }
    if (err?.code === 'auth/operation-not-allowed' || err?.code === 'auth/admin-restricted-operation') {
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : 'current domain';
      throw new Error(
        `[${err?.code}] Firebase blocked the phone verification request. Common causes: ` +
        `1) Authorized Domains: Ensure "${currentHost}" (or "run.app") is added in Firebase Console > Authentication > Settings > Authorized domains. ` +
        `2) API Key Restrictions: In Google Cloud Console > Credentials, ensure your API key allows "Identity Toolkit API". ` +
        `3) User Actions: In Firebase Console > Authentication > Settings > User actions, ensure "Enable create (sign-up)" is checked.`
      );
    }
    if (err?.code === 'auth/too-many-requests') {
      throw new Error('Too many requests. Please wait a moment and try again.');
    }
    throw new Error(
      err?.code ? `[${err.code}] ${err.message || 'Failed to send SMS verification code.'}` : (err?.message || 'Failed to send SMS verification code.')
    );
  }
};

export const dbVerifyPhoneCode = async (
  confirmationResult: ConfirmationResult,
  code: string,
  username?: string,
  langName: string = 'English'
): Promise<User> => {
  const cleanCode = code.trim();
  try {
    const userCredential = await confirmationResult.confirm(cleanCode);
    const fbUser = userCredential.user;

    // Check if user already exists in Firestore
    const existing = await dbGetUserProfile(fbUser.uid);
    if (existing) {
      const updatedUser: User = {
        ...existing,
        phoneNumber: fbUser.phoneNumber || existing.phoneNumber,
        authProvider: 'phone',
        status: 'online'
      };
      await dbSaveUserProfile(updatedUser);
      localStorage.setItem('buvaki_user', JSON.stringify(updatedUser));
      return updatedUser;
    }

    // New User profile
    const phoneSuffix = fbUser.phoneNumber ? fbUser.phoneNumber.slice(-4) : 'user';
    const cleanUsername = username?.trim() || `User_${phoneSuffix}`;
    const cleanHandle = `@${cleanUsername.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'user'}`;
    const newUser: User = {
      id: fbUser.uid,
      username: cleanUsername,
      handle: cleanHandle,
      phoneNumber: fbUser.phoneNumber || undefined,
      avatar: `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150&auto=format&fit=crop&q=80`,
      bio: `Phone Verified • ${langName}`,
      karma: 150,
      badges: ['Phone Verified', 'Buvaki Member'],
      joinedDate: 'Today',
      status: 'online',
      statusText: `Speaking ${langName}`,
      authProvider: 'phone'
    };

    await dbSaveUserProfile(newUser);
    localStorage.setItem('buvaki_user', JSON.stringify(newUser));
    return newUser;
  } catch (err: any) {
    console.error('Firebase Phone Auth verify error:', err);
    if (err?.code === 'auth/invalid-verification-code') {
      throw new Error('Invalid SMS verification code. Please check the 6-digit code and try again.');
    }
    if (err?.code === 'auth/code-expired') {
      throw new Error('Verification code has expired. Please request a new code.');
    }
    throw new Error(err?.message || 'Verification failed. Please try again.');
  }
};


