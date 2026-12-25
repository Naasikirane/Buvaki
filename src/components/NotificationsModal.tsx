import React, { useEffect } from 'react';
import {
  Award,
  Bell,
  CheckCheck,
  Heart,
  LogIn,
  MessageCircle,
  UserPlus,
  X,
} from 'lucide-react';
import { NotificationItem, User } from '../types';
import { formatFullExactDateTime, formatRealTimestamp } from '../lib/timeUtils';

interface NotificationsModalProps {
  currentUser: User | null;
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkAllRead: () => void;
  onSelectNotification: (notif: NotificationItem) => void;
  onSignIn: () => Promise<void>;
}

function getInitials(name?: string): string {
  if (!name) return 'B';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  currentUser,
  notifications,
  onClose,
  onMarkAllRead,
  onSelectNotification,
  onSignIn,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 flex items-start justify-end sm:p-4 sm:pt-16"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full h-full sm:h-auto sm:max-h-[calc(100vh-5.5rem)] sm:w-[400px] bg-white sm:rounded-2xl sm:border sm:border-[#0f0f0f]/10 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <header className="flex items-center justify-between px-4 py-3.5 border-b border-[#0f0f0f]/10 shrink-0">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#0f0f0f]" />
            <h2 className="text-[15px] font-bold text-[#0f0f0f]">Notifications</h2>
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-[6px] bg-[#ff235a] text-white text-[11px] font-semibold leading-none tabular-nums">
                {unreadCount}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {currentUser && unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="h-8 px-2.5 rounded-[8px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Mark read</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="w-8 h-8 rounded-[8px] hover:bg-[#f2f2f2] text-[#606060] hover:text-[#0f0f0f] flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto divide-y divide-[#0f0f0f]/5">
          {!currentUser ? (
            <div className="py-14 px-6 text-center">
              <div className="w-11 h-11 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-3">
                <Bell className="w-5 h-5 text-[#ff235a]" />
              </div>
              <p className="text-sm font-semibold text-[#0f0f0f]">
                Sign in to see your notifications
              </p>
              <p className="mt-1 text-xs text-[#606060]">
                Get updates when creators receive likes, comments, and new followers.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onSignIn();
                }}
                className="mt-4 h-9 px-4 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign in</span>
              </button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-14 px-6 text-center">
              <div className="w-11 h-11 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-3">
                <Bell className="w-5 h-5 text-[#606060]" />
              </div>
              <p className="text-sm font-semibold text-[#0f0f0f]">No notifications yet</p>
              <p className="mt-1 text-xs text-[#606060]">
                Likes, comments, and new followers will appear here.
              </p>
            </div>
          ) : (
            notifications.map((n) => {
              const isLike = n.type === 'like' || n.type === 'upvote';
              const isComment = n.type === 'comment' || n.type === 'reply';
              const isFollow = n.type === 'follow';

              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    onSelectNotification(n);
                    onClose();
                  }}
                  className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors hover:bg-[#f2f2f2]/80 ${
                    n.read ? 'bg-white' : 'bg-[#ff235a]/[0.04]'
                  }`}
                >
                  <div className="relative shrink-0">
                    {n.actorAvatar ? (
                      <img
                        src={n.actorAvatar}
                        alt={n.actorName || 'User'}
                        width={36}
                        height={36}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 rounded-full object-cover ring-1 ring-black/8"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#e5e5e5] flex items-center justify-center text-xs font-semibold text-[#0f0f0f]">
                        {getInitials(n.actorName || n.title)}
                      </div>
                    )}
                    <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-white ring-1 ring-black/10 flex items-center justify-center">
                      {isLike && <Heart className="w-2.5 h-2.5 fill-[#ff235a] text-[#ff235a]" />}
                      {isComment && <MessageCircle className="w-2.5 h-2.5 text-[#0f0f0f]" />}
                      {isFollow && <UserPlus className="w-2.5 h-2.5 text-[#0f0f0f]" />}
                      {!isLike && !isComment && !isFollow && (
                        <Award className="w-2.5 h-2.5 text-[#ff235a]" />
                      )}
                    </span>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-semibold text-[#0f0f0f] leading-snug">
                        {n.title}
                      </p>
                      {!n.read && (
                        <span
                          className="w-2 h-2 rounded-full bg-[#ff235a] shrink-0 mt-1.5"
                          aria-label="Unread"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 text-[12px] text-[#606060] leading-snug line-clamp-2">
                      {n.message}
                    </p>
                    <time
                      dateTime={n.timestamp}
                      title={formatFullExactDateTime(n.timestamp)}
                      className="mt-1 block text-[11px] text-[#888888] tabular-nums"
                    >
                      {formatRealTimestamp(n.timestamp)}
                    </time>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
