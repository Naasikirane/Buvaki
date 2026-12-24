import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Film,
  Hash,
  ImagePlus,
  Loader2,
  LogIn,
  Upload,
  X,
} from 'lucide-react';
import { Post, User } from '../types';
import {
  dbCreatePost,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  claimMediaOwnership,
  uploadMediaFile,
} from '../lib/videoUploadService';
import { fetchCountryCode } from '../lib/useCountryCode';
import { getUserPrimaryLanguage } from '../lib/ranking';

interface CreatePageProps {
  currentUser: User | null;
  onBack: () => void;
  onPublished: (post: Post) => void;
  onSignIn: () => Promise<void>;
  isSigningIn?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function normalizeTag(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^#+/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
  return cleaned ? `#${cleaned}` : '';
}

function deriveTitle(description: string, filename: string): string {
  const firstLine = description
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);

  if (firstLine) {
    if (firstLine.length <= 80) return firstLine;
    const clipped = firstLine.slice(0, 77);
    const lastSpace = clipped.lastIndexOf(' ');
    return `${lastSpace > 40 ? clipped.slice(0, lastSpace) : clipped}...`;
  }

  const base = filename.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  return base || 'Untitled video';
}

function canvasToWebpOrJpeg(
  canvas: HTMLCanvasElement,
  baseName: string,
  quality = 0.82
): Promise<File | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (webpBlob) => {
        if (webpBlob && webpBlob.type === 'image/webp') {
          resolve(new File([webpBlob], `${baseName}.webp`, { type: 'image/webp' }));
          return;
        }
        canvas.toBlob(
          (jpgBlob) => {
            if (!jpgBlob) {
              resolve(null);
              return;
            }
            resolve(new File([jpgBlob], `${baseName}.jpg`, { type: 'image/jpeg' }));
          },
          'image/jpeg',
          quality
        );
      },
      'image/webp',
      quality
    );
  });
}

function optimizeThumbnailToWebp(file: File): Promise<File> {
  if (file.type === 'image/webp' && file.size <= 180 * 1024) {
    return Promise.resolve(file);
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      URL.revokeObjectURL(objectUrl);
      const maxWidth = 1280;
      const maxHeight = 720;
      const scale = Math.min(maxWidth / img.width, maxHeight / img.height, 1);
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const optimized = await canvasToWebpOrJpeg(canvas, `thumb_${Date.now()}`, 0.82);
      resolve(optimized || file);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

function captureThumbnailFromVideo(file: File): Promise<File | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
    };

    const finish = (result: File | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      cleanup();
      resolve(result);
    };

    const timeoutId = window.setTimeout(() => finish(null), 6000);

    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    video.addEventListener(
      'loadedmetadata',
      () => {
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        const targetTime = dur > 0 ? Math.min(1.5, Math.max(0.1, dur * 0.15)) : 0.1;
        try {
          video.currentTime = targetTime;
        } catch {
          finish(null);
        }
      },
      { once: true }
    );

    video.addEventListener(
      'seeked',
      () => {
        try {
          const srcW = video.videoWidth;
          const srcH = video.videoHeight;
          if (!srcW || !srcH) {
            finish(null);
            return;
          }
          const maxWidth = 1280;
          const scale = srcW > maxWidth ? maxWidth / srcW : 1;
          const width = Math.round(srcW * scale);
          const height = Math.round(srcH * scale);

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            finish(null);
            return;
          }
          ctx.drawImage(video, 0, 0, width, height);
          canvasToWebpOrJpeg(canvas, `thumb_${Date.now()}`, 0.82).then(finish);
        } catch {
          finish(null);
        }
      },
      { once: true }
    );

    video.addEventListener('error', () => finish(null), { once: true });
    video.src = objectUrl;
  });
}

export const CreatePage: React.FC<CreatePageProps> = ({
  currentUser,
  onBack,
  onPublished,
  onSignIn,
  isSigningIn = false,
}) => {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState<string>('');
  const [videoDuration, setVideoDuration] = useState<string>('');
  const [isDraggingVideo, setIsDraggingVideo] = useState(false);

  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [thumbnailPreviewUrl, setThumbnailPreviewUrl] = useState<string>('');
  const [isDraggingThumb, setIsDraggingThumb] = useState(false);

  const [description, setDescription] = useState('');
  const [hashtagInput, setHashtagInput] = useState('');
  const [hashtags, setHashtags] = useState<string[]>([]);

  const [isPublishing, setIsPublishing] = useState(false);
  const [uploadStage, setUploadStage] = useState<string>('');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const videoInputRef = useRef<HTMLInputElement>(null);
  const thumbInputRef = useRef<HTMLInputElement>(null);

  // Clean up object URLs on change / unmount
  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  useEffect(() => {
    return () => {
      if (thumbnailPreviewUrl) URL.revokeObjectURL(thumbnailPreviewUrl);
    };
  }, [thumbnailPreviewUrl]);

  const handleSelectVideo = (file: File | undefined | null) => {
    if (!file) return;
    const isVideo =
      file.type.startsWith('video/') ||
      /\.(mp4|webm|mov|mkv|avi|m4v)$/i.test(file.name);
    if (!isVideo) {
      setErrorMsg('Please select a valid video file (MP4, WebM, MOV, or MKV).');
      return;
    }
    if (file.size > 300 * 1024 * 1024) {
      setErrorMsg('Video file must be under 300 MB.');
      return;
    }
    setErrorMsg(null);
    setVideoDuration('');
    setVideoFile(file);
    setVideoPreviewUrl(URL.createObjectURL(file));
  };

  const handleSelectThumbnail = (file: File | undefined | null) => {
    if (!file) return;
    const isImage =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif)$/i.test(file.name);
    if (!isImage) {
      setErrorMsg('Please select a valid image file for the thumbnail.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setErrorMsg('Thumbnail image must be under 15 MB.');
      return;
    }
    setErrorMsg(null);
    setThumbnailFile(file);
    setThumbnailPreviewUrl(URL.createObjectURL(file));
  };

  const addHashtagsFromText = (raw: string) => {
    const tokens = raw.split(/[\s,]+/);
    if (tokens.length === 0) return;
    setHashtags((prev) => {
      const next = [...prev];
      const existing = new Set(prev.map((t) => t.toLowerCase()));
      for (const token of tokens) {
        const tag = normalizeTag(token);
        if (!tag || existing.has(tag.toLowerCase()) || next.length >= 20) continue;
        existing.add(tag.toLowerCase());
        next.push(tag);
      }
      return next;
    });
  };

  const handleHashtagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
      if (hashtagInput.trim()) {
        e.preventDefault();
        addHashtagsFromText(hashtagInput);
        setHashtagInput('');
      }
    } else if (e.key === 'Backspace' && !hashtagInput && hashtags.length > 0) {
      setHashtags((prev) => prev.slice(0, -1));
    }
  };

  const removeHashtag = (tagToRemove: string) => {
    setHashtags((prev) => prev.filter((t) => t !== tagToRemove));
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!currentUser) {
      setErrorMsg('Please sign in first to publish your video.');
      return;
    }
    if (!videoFile) {
      setErrorMsg('Please upload a video file.');
      return;
    }

    // Include any pending text typed into the hashtag input
    const pendingTag = hashtagInput.trim() ? normalizeTag(hashtagInput) : '';
    const finalTags = [...hashtags];
    if (
      pendingTag &&
      !finalTags.some((t) => t.toLowerCase() === pendingTag.toLowerCase()) &&
      finalTags.length < 20
    ) {
      finalTags.push(pendingTag);
    }

    setIsPublishing(true);
    setUploadProgress(0);

    try {
      // 1. Upload video file
      setUploadStage('Uploading video...');
      const videoRes = await uploadMediaFile(
        videoFile,
        currentUser.id,
        currentUser.handle || '',
        'long',
        videoFile.name,
        (pct) => {
          const scaled = thumbnailFile ? Math.round(pct * 0.75) : Math.round(pct * 0.9);
          setUploadProgress(scaled);
        }
      );

      if (!videoRes.success || !videoRes.url) {
        throw new Error(videoRes.error || 'Video upload failed. Please try again.');
      }

      // 2. Upload user-selected thumbnail (optimized to WebP), or silently extract one from the video
      let thumbnailUrl = '';
      if (thumbnailFile) {
        setUploadStage('Uploading thumbnail...');
        const optimizedThumb = await optimizeThumbnailToWebp(thumbnailFile);
        const thumbRes = await uploadMediaFile(
          optimizedThumb,
          currentUser.id,
          currentUser.handle || '',
          'image',
          optimizedThumb.name,
          (pct) => setUploadProgress(75 + Math.round(pct * 0.15))
        );
        if (!thumbRes.success || !thumbRes.url) {
          throw new Error(thumbRes.error || 'Thumbnail upload failed. Please try again.');
        }
        thumbnailUrl = thumbRes.url;
      } else {
        try {
          const autoThumb = await captureThumbnailFromVideo(videoFile);
          if (autoThumb) {
            const thumbRes = await uploadMediaFile(
              autoThumb,
              currentUser.id,
              currentUser.handle || '',
              'image',
              autoThumb.name
            );
            if (thumbRes.success && thumbRes.url) {
              thumbnailUrl = thumbRes.url;
            }
          }
        } catch {
          // Silently continue without blocking publish
        }
      }

      // 3. Save post to Firestore
      setUploadStage('Publishing...');
      setUploadProgress(95);

      const cleanDescription = description.trim();
      const title = deriveTitle(cleanDescription, videoFile.name);
      const postId = `post_${Date.now()}`;

      const detectedCountry = (await fetchCountryCode()) || currentUser.country || undefined;
      const detectedLanguage = getUserPrimaryLanguage() || currentUser.preferredLanguage || undefined;

      let createdPost: Post;
      try {
        createdPost = await dbCreatePost({
          id: postId,
          subBuvakiId: 'general',
          subBuvakiName: 'General',
          author: currentUser,
          authorId: currentUser.id,
          mediaId: videoRes.mediaId,
          title,
          content: cleanDescription,
          type: 'long',
          isLong: true,
          isShort: false,
          videoUrl: videoRes.url,
          imageUrl: thumbnailUrl || undefined,
          duration: videoDuration || undefined,
          viewsCount: 0,
          tags: finalTags,
          country: detectedCountry,
          language: detectedLanguage,
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `posts/${postId}`);
        throw fsErr;
      }

      // Best-effort link media ownership on backend vault
      if (videoRes.storageProvider === 'server_vault' && videoRes.mediaId) {
        claimMediaOwnership(videoRes.mediaId, createdPost.id, currentUser.id).catch(() => {});
      }

      setUploadProgress(100);
      onPublished(createdPost);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Something went wrong while publishing.';
      setErrorMsg(msg);
      setIsPublishing(false);
      setUploadStage('');
    }
  };

  return (
    <section className="w-full pt-14 min-h-screen bg-white">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        {/* Page Header */}
        <div className="flex items-center justify-between gap-4 mb-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              disabled={isPublishing}
              aria-label="Back to home"
              className="w-10 h-10 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] flex items-center justify-center shrink-0 transition-colors disabled:opacity-50"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-xl sm:text-2xl font-semibold text-[#0f0f0f] tracking-[-0.02em] truncate">
              Upload video
            </h1>
          </div>

          {currentUser && (
            <div className="hidden sm:flex items-center gap-2.5 text-sm text-[#606060] min-w-0">
              <img
                src={currentUser.avatar}
                alt={currentUser.username}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover ring-1 ring-black/10 shrink-0"
              />
              <span className="truncate font-medium text-[#0f0f0f]">
                {currentUser.username}
              </span>
            </div>
          )}
        </div>

        {/* Sign-in Prompt if Signed Out */}
        {!currentUser && (
          <div className="mb-8 p-4 rounded-[10px] bg-[#f8f8f8] border border-[#0f0f0f]/10 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-[#0f0f0f]">
              Sign in with Google to publish your video.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              disabled={isSigningIn}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium transition-colors disabled:opacity-60"
            >
              {isSigningIn ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <LogIn className="w-4 h-4" />
              )}
              <span>Sign in</span>
            </button>
          </div>
        )}

        <form onSubmit={handlePublish} className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Video & Thumbnail */}
          <div className="lg:col-span-7 space-y-6">
            {/* Video File */}
            <div>
              <label className="block text-sm font-medium text-[#0f0f0f] mb-2">
                Video file
              </label>
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*,.mp4,.webm,.mov,.mkv,.avi,.m4v"
                className="hidden"
                onChange={(e) => {
                  handleSelectVideo(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              {videoFile && videoPreviewUrl ? (
                <div className="rounded-[10px] overflow-hidden border border-[#0f0f0f]/10 bg-[#0f0f0f]">
                  <div className="relative aspect-video w-full bg-black">
                    <video
                      src={videoPreviewUrl}
                      poster={thumbnailPreviewUrl || undefined}
                      controls
                      playsInline
                      onLoadedMetadata={(e) => {
                        const dur = formatDuration(e.currentTarget.duration);
                        if (dur) setVideoDuration(dur);
                      }}
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="bg-[#f8f8f8] px-3.5 py-2.5 flex items-center justify-between gap-3 border-t border-[#0f0f0f]/8">
                    <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm text-[#0f0f0f]">
                      <Film className="w-4 h-4 text-[#ff235a] shrink-0" />
                      <span className="truncate font-medium">{videoFile.name}</span>
                      <span className="text-[#606060] shrink-0 tabular-nums">
                        {formatBytes(videoFile.size)}
                      </span>
                      {videoDuration && (
                        <>
                          <span className="text-[#606060]" aria-hidden="true">·</span>
                          <span className="text-[#606060] shrink-0 tabular-nums">
                            {videoDuration}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isPublishing}
                        onClick={() => videoInputRef.current?.click()}
                        className="px-2.5 py-1 rounded-[8px] text-xs font-medium text-[#0f0f0f] bg-white border border-[#0f0f0f]/12 hover:bg-[#f2f2f2] transition-colors disabled:opacity-50"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        disabled={isPublishing}
                        aria-label="Remove video"
                        onClick={() => {
                          setVideoFile(null);
                          setVideoPreviewUrl('');
                          setVideoDuration('');
                        }}
                        className="p-1 rounded-[8px] text-[#606060] hover:text-[#0f0f0f] hover:bg-[#e5e5e5] transition-colors disabled:opacity-50"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingVideo(true);
                  }}
                  onDragLeave={() => setIsDraggingVideo(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingVideo(false);
                    handleSelectVideo(e.dataTransfer.files?.[0]);
                  }}
                  className={`w-full aspect-video rounded-[10px] border border-dashed flex flex-col items-center justify-center px-6 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] ${
                    isDraggingVideo
                      ? 'border-[#ff235a] bg-[#ff235a]/5'
                      : 'border-[#0f0f0f]/20 bg-[#fafafa] hover:bg-[#f4f4f4]'
                  }`}
                >
                  <span className="w-12 h-12 rounded-[10px] bg-white border border-[#0f0f0f]/10 flex items-center justify-center mb-3">
                    <Upload className="w-5 h-5 text-[#ff235a]" />
                  </span>
                  <span className="text-sm font-medium text-[#0f0f0f]">
                    Click to select a video or drag and drop
                  </span>
                  <span className="mt-1 text-xs text-[#606060]">
                    MP4, WebM, MOV, or MKV · up to 300 MB
                  </span>
                </button>
              )}
            </div>

            {/* Thumbnail File */}
            <div>
              <label className="block text-sm font-medium text-[#0f0f0f] mb-2">
                Thumbnail
              </label>
              <input
                ref={thumbInputRef}
                type="file"
                accept="image/*,.png,.jpg,.jpeg,.webp,.gif"
                className="hidden"
                onChange={(e) => {
                  handleSelectThumbnail(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />

              {thumbnailFile && thumbnailPreviewUrl ? (
                <div className="relative aspect-video w-full sm:w-80 rounded-[10px] overflow-hidden border border-[#0f0f0f]/10 bg-[#f2f2f2] group">
                  <img
                    src={thumbnailPreviewUrl}
                    alt="Thumbnail preview"
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute top-2 right-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isPublishing}
                      onClick={() => thumbInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-[8px] text-xs font-medium text-white bg-black/70 hover:bg-black/85 transition-colors disabled:opacity-50"
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      disabled={isPublishing}
                      aria-label="Remove thumbnail"
                      onClick={() => {
                        setThumbnailFile(null);
                        setThumbnailPreviewUrl('');
                      }}
                      className="p-1 rounded-[8px] text-white bg-black/70 hover:bg-black/85 transition-colors disabled:opacity-50"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => thumbInputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingThumb(true);
                  }}
                  onDragLeave={() => setIsDraggingThumb(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingThumb(false);
                    handleSelectThumbnail(e.dataTransfer.files?.[0]);
                  }}
                  className={`w-full sm:w-80 aspect-video rounded-[10px] border border-dashed flex flex-col items-center justify-center px-4 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f] ${
                    isDraggingThumb
                      ? 'border-[#ff235a] bg-[#ff235a]/5'
                      : 'border-[#0f0f0f]/20 bg-[#fafafa] hover:bg-[#f4f4f4]'
                  }`}
                >
                  <ImagePlus className="w-5 h-5 text-[#606060] mb-2" />
                  <span className="text-sm font-medium text-[#0f0f0f]">
                    Upload thumbnail
                  </span>
                  <span className="mt-0.5 text-xs text-[#606060]">
                    16:9 image (JPG, PNG, WebP)
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Right Column: Description, Hashtags, Publish */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            {/* Description */}
            <div>
              <label
                htmlFor="video-description"
                className="block text-sm font-medium text-[#0f0f0f] mb-2"
              >
                Description
              </label>
              <textarea
                id="video-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={isPublishing}
                rows={7}
                maxLength={5000}
                placeholder="Write a description for your video..."
                className="w-full rounded-[10px] border border-[#0f0f0f]/15 bg-white px-3.5 py-3 text-sm text-[#0f0f0f] placeholder-[#888888] leading-relaxed resize-y focus:outline-none focus:border-[#0f0f0f] transition-colors disabled:opacity-60"
              />
            </div>

            {/* Hashtags */}
            <div>
              <label
                htmlFor="video-hashtags"
                className="block text-sm font-medium text-[#0f0f0f] mb-2"
              >
                Hashtags
              </label>
              <div className="flex items-center gap-2 h-11 rounded-[10px] border border-[#0f0f0f]/15 bg-white px-3.5 focus-within:border-[#0f0f0f] transition-colors">
                <Hash className="w-4 h-4 text-[#606060] shrink-0" />
                <input
                  id="video-hashtags"
                  type="text"
                  value={hashtagInput}
                  disabled={isPublishing}
                  onChange={(e) => setHashtagInput(e.target.value)}
                  onKeyDown={handleHashtagKeyDown}
                  onBlur={() => {
                    if (hashtagInput.trim()) {
                      addHashtagsFromText(hashtagInput);
                      setHashtagInput('');
                    }
                  }}
                  placeholder="Add hashtags and press Enter"
                  className="w-full bg-transparent text-sm text-[#0f0f0f] placeholder-[#888888] focus:outline-none disabled:opacity-60"
                />
              </div>

              {hashtags.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {hashtags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1.5 rounded-[8px] bg-[#f2f2f2] text-xs font-medium text-[#0f0f0f]"
                    >
                      {tag}
                      <button
                        type="button"
                        disabled={isPublishing}
                        onClick={() => removeHashtag(tag)}
                        aria-label={`Remove ${tag}`}
                        className="p-0.5 rounded-[6px] text-[#606060] hover:text-[#0f0f0f] hover:bg-black/10 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Progress Bar while Publishing */}
            {isPublishing && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[#606060] tabular-nums">
                  <span>{uploadStage || 'Uploading...'}</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="h-2 w-full rounded-[10px] bg-[#f2f2f2] overflow-hidden">
                  <div
                    className="h-full bg-[#ff235a] transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}

            {/* Inline Error */}
            {errorMsg && (
              <p
                role="alert"
                className="text-sm text-[#cc0000] bg-[#fff5f5] border border-[#cc0000]/20 rounded-[10px] px-3.5 py-2.5"
              >
                {errorMsg}
              </p>
            )}

            {/* Actions */}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={isPublishing || !videoFile || !currentUser}
                className="flex-1 h-11 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isPublishing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Publishing...</span>
                  </>
                ) : (
                  <span>Publish</span>
                )}
              </button>
              <button
                type="button"
                disabled={isPublishing}
                onClick={onBack}
                className="h-11 px-5 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-sm font-medium transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </form>
      </div>
    </section>
  );
};
