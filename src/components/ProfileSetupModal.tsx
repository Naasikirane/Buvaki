import React, { useState, useRef, useEffect } from 'react';
import { Camera, X, Loader2 } from 'lucide-react';
import { User } from '../types';
import { dbIsHandleTaken, dbSaveUserProfile } from '../lib/firebase';
import { uploadMediaFile } from '../lib/videoUploadService';

interface ProfileSetupModalProps {
  mode: 'setup' | 'edit';
  initialUser: User;
  onComplete: (user: User) => void;
  onCancel?: () => void;
  onSignOut?: () => void;
}

const HANDLE_REGEX = /^[a-z0-9_]{3,30}$/;

function createInitialAvatarDataUrl(name: string): string {
  const initial = (name.trim()[0] || 'U').toUpperCase();
  const safeInitial = /^[A-Z0-9]$/.test(initial) ? initial : 'U';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#0f0f0f"/><text x="60" y="60" dy=".35em" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="52" font-weight="600">${safeInitial}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function resizeImageToWebpBlob(
  file: File,
  maxWidth: number,
  maxHeight: number,
  quality = 0.84
): Promise<{ blob: Blob; ext: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      const ratio = Math.min(maxWidth / width, maxHeight / height, 1);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not process image.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (webpBlob) => {
          if (webpBlob && webpBlob.type === 'image/webp') {
            resolve({ blob: webpBlob, ext: 'webp' });
            return;
          }
          canvas.toBlob(
            (jpgBlob) => {
              if (jpgBlob) resolve({ blob: jpgBlob, ext: 'jpg' });
              else reject(new Error('Could not encode image.'));
            },
            'image/jpeg',
            quality
          );
        },
        'image/webp',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image.'));
    };
    img.src = objectUrl;
  });
}

export const ProfileSetupModal: React.FC<ProfileSetupModalProps> = ({
  mode,
  initialUser,
  onComplete,
  onCancel,
  onSignOut,
}) => {
  const [username, setUsername] = useState(
    mode === 'edit' ? initialUser.username || '' : ''
  );
  const [handle, setHandle] = useState(
    mode === 'edit' ? (initialUser.handle || '').replace(/^@/, '') : ''
  );
  const [avatarUrl, setAvatarUrl] = useState(
    mode === 'edit' ? initialUser.avatar || '' : ''
  );
  const [coverUrl, setCoverUrl] = useState(
    mode === 'edit' ? initialUser.coverPhoto || '' : ''
  );

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string>('');
  const [coverPreview, setCoverPreview] = useState<string>('');

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      if (coverPreview) URL.revokeObjectURL(coverPreview);
    };
  }, [avatarPreview, coverPreview]);

  const displayedAvatar = avatarPreview || avatarUrl;
  const displayedCover = coverPreview || coverUrl;

  const handleSelectImage = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'avatar' | 'cover'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file (JPG, PNG, or WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Please choose an image smaller than 10 MB.');
      return;
    }

    setError('');
    const preview = URL.createObjectURL(file);

    if (target === 'avatar') {
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      setAvatarFile(file);
      setAvatarPreview(preview);
    } else {
      if (coverPreview) URL.revokeObjectURL(coverPreview);
      setCoverFile(file);
      setCoverPreview(preview);
    }
  };

  const handleRemoveCover = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (coverPreview) URL.revokeObjectURL(coverPreview);
    setCoverPreview('');
    setCoverFile(null);
    setCoverUrl('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setError('');

    const trimmedName = username.trim();
    const cleanHandle = handle.trim().toLowerCase().replace(/^@/, '');

    if (!trimmedName) {
      setError('Enter a username.');
      return;
    }
    if (trimmedName.length > 50) {
      setError('Username must be 50 characters or fewer.');
      return;
    }
    if (!HANDLE_REGEX.test(cleanHandle)) {
      setError('Handle must be 3–30 characters using letters, numbers, or underscores.');
      return;
    }

    setIsSaving(true);
    try {
      const normalizedHandle = `@${cleanHandle}`;
      const handleChanged =
        mode === 'setup' ||
        normalizedHandle !== (initialUser.handle || '').toLowerCase();

      if (handleChanged) {
        const taken = await dbIsHandleTaken(cleanHandle, initialUser.id);
        if (taken) {
          setError(`@${cleanHandle} is already taken. Try another one.`);
          setIsSaving(false);
          return;
        }
      }

      let finalAvatarUrl = avatarUrl;
      if (avatarFile) {
        const { blob, ext } = await resizeImageToWebpBlob(avatarFile, 512, 512);
        const result = await uploadMediaFile(
          blob,
          initialUser.id,
          normalizedHandle,
          'image',
          `avatar_${initialUser.id}.${ext}`
        );
        if (!result.success || !result.url) {
          throw new Error(result.error || 'Could not upload profile photo.');
        }
        finalAvatarUrl = result.url;
      } else if (!finalAvatarUrl) {
        finalAvatarUrl = createInitialAvatarDataUrl(trimmedName);
      }

      let finalCoverUrl = coverUrl;
      if (coverFile) {
        const { blob, ext } = await resizeImageToWebpBlob(coverFile, 1440, 560);
        const result = await uploadMediaFile(
          blob,
          initialUser.id,
          normalizedHandle,
          'image',
          `cover_${initialUser.id}.${ext}`
        );
        if (!result.success || !result.url) {
          throw new Error(result.error || 'Could not upload cover photo.');
        }
        finalCoverUrl = result.url;
      }

      const savedUser: User = {
        ...initialUser,
        username: trimmedName,
        handle: normalizedHandle,
        avatar: finalAvatarUrl,
        coverPhoto: finalCoverUrl || '',
        karma: initialUser.karma ?? 0,
        badges: initialUser.badges || [],
        joinedDate: initialUser.joinedDate || new Date().toISOString(),
        status: 'online',
        authProvider: initialUser.authProvider || 'google',
        isProfileCompleted: true,
        isFirstTimeUser: false,
      };

      await dbSaveUserProfile(savedUser, mode === 'edit' ? initialUser : null);
      localStorage.setItem('buvaki_user', JSON.stringify(savedUser));
      onComplete(savedUser);
    } catch (err: any) {
      setError(err?.message || 'Could not save your profile. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const cardContent = (
    <div className="w-full max-w-[480px] bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-sm">
      <form onSubmit={handleSubmit}>
        {/* Cover Photo */}
        <div
          onClick={() => coverInputRef.current?.click()}
          className="relative w-full h-36 sm:h-40 bg-neutral-100 cursor-pointer group overflow-hidden"
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              coverInputRef.current?.click();
            }
          }}
          aria-label="Upload cover photo"
        >
          {displayedCover ? (
            <img
              src={displayedCover}
              alt="Cover preview"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-neutral-400 text-xs font-medium gap-1.5">
              <Camera className="w-4 h-4" />
              <span>Add cover photo</span>
            </div>
          )}

          <div
            className={`absolute inset-0 bg-black/35 flex items-center justify-center text-white text-xs font-medium gap-1.5 transition-opacity ${
              displayedCover ? 'opacity-0 group-hover:opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            <Camera className="w-4 h-4" />
            <span>{displayedCover ? 'Change cover' : 'Add cover photo'}</span>
          </div>

          {displayedCover && (
            <button
              type="button"
              onClick={handleRemoveCover}
              className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
              aria-label="Remove cover photo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {mode === 'edit' && onCancel && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCancel();
              }}
              className="absolute top-2.5 left-2.5 w-7 h-7 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center transition-colors"
              aria-label="Close"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <input
          ref={coverInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => handleSelectImage(e, 'cover')}
          className="hidden"
        />
        <input
          ref={avatarInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => handleSelectImage(e, 'avatar')}
          className="hidden"
        />

        {/* Body */}
        <div className="px-6 pb-6">
          {/* Avatar overlapping cover */}
          <div className="-mt-11 mb-4 flex items-end justify-between">
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="relative w-22 h-22 rounded-full border-4 border-white bg-neutral-100 overflow-hidden group focus:outline-none focus:ring-2 focus:ring-[#ff235a]/40 shrink-0"
              aria-label="Upload profile photo"
            >
              {displayedAvatar ? (
                <img
                  src={displayedAvatar}
                  alt="Profile preview"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-neutral-900 text-white text-2xl font-semibold">
                  {(username.trim()[0] || '').toUpperCase() || (
                    <Camera className="w-5 h-5 text-neutral-300" />
                  )}
                </div>
              )}
              <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <Camera className="w-5 h-5 text-white" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              className="text-xs font-medium text-neutral-600 hover:text-neutral-900 px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 transition-colors"
            >
              {displayedAvatar ? 'Change photo' : 'Upload photo'}
            </button>
          </div>

          <div className="mb-5">
            <h1 className="text-xl font-bold text-[#0f0f0f] tracking-tight">
              {mode === 'setup' ? 'Create your profile' : 'Edit profile'}
            </h1>
            <p className="text-sm text-neutral-500 mt-0.5">
              {mode === 'setup'
                ? 'Choose how you appear on Buvaki.'
                : 'Update your name, handle, and photos.'}
            </p>
          </div>

          {error && (
            <div className="mb-4 px-3 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="space-y-4">
            <div>
              <label
                htmlFor="profile-username"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Username
              </label>
              <input
                id="profile-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                maxLength={50}
                placeholder="Your display name"
                autoFocus={mode === 'setup'}
                className="w-full px-3.5 py-2.5 rounded-lg border border-neutral-300 text-sm text-[#0f0f0f] placeholder-neutral-400 focus:outline-none focus:border-[#0f0f0f] transition-colors"
                required
              />
            </div>

            <div>
              <label
                htmlFor="profile-handle"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Handle
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3.5 text-neutral-400 text-sm select-none">
                  @
                </span>
                <input
                  id="profile-handle"
                  type="text"
                  value={handle}
                  onChange={(e) =>
                    setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
                  }
                  maxLength={30}
                  placeholder="yourhandle"
                  className="w-full pl-8 pr-3.5 py-2.5 rounded-lg border border-neutral-300 text-sm text-[#0f0f0f] placeholder-neutral-400 focus:outline-none focus:border-[#0f0f0f] transition-colors"
                  required
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="mt-6 w-full py-2.5 px-4 rounded-lg bg-[#0f0f0f] hover:bg-neutral-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {isSaving
                ? 'Saving...'
                : mode === 'setup'
                ? 'Create profile'
                : 'Save changes'}
            </span>
          </button>

          {onSignOut && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={onSignOut}
                disabled={isSaving}
                className="text-xs text-neutral-500 hover:text-[#0f0f0f] transition-colors"
              >
                {mode === 'setup' ? 'Use a different account' : 'Sign out'}
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );

  if (mode === 'setup') {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center px-4 py-10">
        {cardContent}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center px-4 py-6"
      onClick={() => !isSaving && onCancel?.()}
      role="dialog"
      aria-modal="true"
      aria-label="Edit profile"
    >
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[480px]">
        {cardContent}
      </div>
    </div>
  );
};
