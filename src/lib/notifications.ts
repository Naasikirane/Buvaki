import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { NotificationItem, User } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { getTimestampEpoch } from './timeUtils';

export interface CreateNotificationInput {
  recipientId: string;
  actor: Pick<User, 'id' | 'username' | 'avatar'>;
  type: 'follow' | 'like' | 'comment';
  title: string;
  message: string;
  targetPostId?: string;
  targetUserId?: string;
}

export async function sendNotification(input: CreateNotificationInput): Promise<void> {
  const { recipientId, actor, type, title, message, targetPostId, targetUserId } = input;
  if (!recipientId || !actor?.id || recipientId === actor.id) return;

  const now = Date.now();
  const payload: Record<string, unknown> = {
    recipientId,
    actorId: actor.id,
    actorName: (actor.username || 'Someone').slice(0, 60),
    type,
    title: title.slice(0, 120),
    message: message.slice(0, 240),
    read: false,
    timestamp: new Date(now).toISOString(),
    createdAtEpoch: now,
  };
  if (actor.avatar && typeof actor.avatar === 'string' && actor.avatar.length <= 500) {
    payload.actorAvatar = actor.avatar;
  }
  if (targetPostId) {
    payload.targetPostId = targetPostId;
  }
  if (targetUserId) {
    payload.targetUserId = targetUserId;
  }

  try {
    await addDoc(collection(db, 'notifications'), payload);
  } catch (err) {
    // Non-blocking: notification delivery should never break the primary action
    handleFirestoreError(err, OperationType.CREATE, 'notifications');
  }
}

export function subscribeToNotifications(
  userId: string,
  onUpdate: (items: NotificationItem[]) => void
): () => void {
  if (!userId) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, 'notifications'),
    where('recipientId', '==', userId),
    limit(40)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: NotificationItem[] = snapshot.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationItem, 'id'>) }))
        .sort((a, b) => {
          const tA = a.createdAtEpoch || getTimestampEpoch(a.timestamp);
          const tB = b.createdAtEpoch || getTimestampEpoch(b.timestamp);
          return tB - tA;
        });
      onUpdate(items);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, `notifications?recipientId=${userId}`);
    }
  );
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  if (!notificationId) return;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(items: NotificationItem[]): Promise<void> {
  const unread = items.filter((n) => !n.read && n.id);
  if (unread.length === 0) return;

  try {
    const batch = writeBatch(db);
    unread.slice(0, 50).forEach((n) => {
      batch.update(doc(db, 'notifications', n.id), { read: true });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications');
  }
}
