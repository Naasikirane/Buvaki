import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  Clock,
  HardDriveDownload,
  Lock,
  Play,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { Post } from '../types';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  clearAllOfflineDownloads,
  formatBytes,
  getAllOfflineDownloads,
  getDownloadLeaseStatus,
  getOfflineStorageEstimate,
  OFFLINE_DOWNLOADS_EVENT,
  OFFLINE_LEASE_DAYS,
  OfflineDownloadMeta,
  offlineMetaToPost,
  removeOfflineDownload,
  verifyOnlineAndRenew,
} from '../lib/offlineDownloads';

interface DownloadsPageProps {
  onBack: () => void;
  onSelectPost: (post: Post) => void;
}

interface DownloadCardProps {
  item: OfflineDownloadMeta;
  onPlay: () => void;
  onDelete: () => void;
}

const DownloadCard: React.FC<DownloadCardProps> = ({ item, onPlay, onDelete }) => {
  const [thumbObjectUrl, setThumbObjectUrl] = useState<string | null>(null);
  const lease = useMemo(() => getDownloadLeaseStatus(item), [item]);

  useEffect(() => {
    if (!item.thumbnailBlob) {
      setThumbObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(item.thumbnailBlob);
    setThumbObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [item.thumbnailBlob]);

  const thumbSrc = thumbObjectUrl || item.thumbnailUrl || '';

  return (
    <article className="group flex flex-col">
      <button
        type="button"
        onClick={onPlay}
        className="relative aspect-video w-full rounded-[10px] overflow-hidden bg-[#181818] text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0f0f0f]"
      >
        {thumbSrc ? (
          <img
            src={thumbSrc}
            alt={item.title}
            className={`w-full h-full object-cover transition-transform duration-200 ${
              lease.expired ? 'opacity-45 grayscale' : 'group-hover:scale-[1.02]'
            }`}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-[#1f1f1f]">
            <Play className="w-8 h-8 text-white/50" />
          </div>
        )}

        {item.duration && (
          <span className="absolute bottom-2 right-2 rounded-[5px] bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
            {item.duration}
          </span>
        )}

        {lease.expired ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 px-3 text-center">
            <Lock className="w-5 h-5 text-white mb-1.5" />
            <span className="text-[11px] font-semibold text-white">
              Connect to renew
            </span>
          </div>
        ) : (
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors flex items-center justify-center">
            <span className="w-10 h-10 rounded-full bg-black/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
              <Play className="w-4 h-4 fill-white ml-0.5" />
            </span>
          </div>
        )}
      </button>

      <div className="mt-2.5 flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onPlay}
          className="min-w-0 text-left flex-1 focus:outline-none"
        >
          <h3 className="text-[14px] font-semibold text-[#0f0f0f] leading-snug line-clamp-2 group-hover:underline">
            {item.title}
          </h3>
          <p className="mt-0.5 text-[12px] text-[#606060] truncate">
            {item.authorName || 'Creator'} · {formatBytes(item.sizeBytes)}
          </p>
          <p
            className={`mt-0.5 text-[11px] inline-flex items-center gap-1 tabular-nums ${
              lease.expired ? 'text-[#ff235a] font-medium' : 'text-[#606060]'
            }`}
          >
            <Clock className="w-3 h-3 shrink-0" />
            {lease.expired
              ? 'Expired — go online to renew'
              : `Available offline · ${lease.remainingDays} ${
                  lease.remainingDays === 1 ? 'day' : 'days'
                } left`}
          </p>
        </button>

        <button
          type="button"
          onClick={onDelete}
          aria-label={`Remove ${item.title} from downloads`}
          data-tooltip="Remove download"
          data-tooltip-placement="top"
          className="p-2 rounded-[8px] text-[#606060] hover:text-[#ff235a] hover:bg-[#f2f2f2] transition-colors shrink-0"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </article>
  );
};

export const DownloadsPage: React.FC<DownloadsPageProps> = ({
  onBack,
  onSelectPost,
}) => {
  const isOnline = useOnlineStatus();
  const [downloads, setDownloads] = useState<OfflineDownloadMeta[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRenewing, setIsRenewing] = useState(false);
  const [storageInfo, setStorageInfo] = useState<{
    usage: number;
    quota: number;
  } | null>(null);
  const [renewNotice, setRenewNotice] = useState<string | null>(null);

  const loadDownloads = useCallback(async () => {
    const [items, estimate] = await Promise.all([
      getAllOfflineDownloads(),
      getOfflineStorageEstimate(),
    ]);
    setDownloads(items);
    setStorageInfo(estimate);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    document.title = 'Downloads — Buvaki';
    loadDownloads();

    const handleChange = () => {
      loadDownloads();
    };
    window.addEventListener(OFFLINE_DOWNLOADS_EVENT, handleChange);
    return () => {
      window.removeEventListener(OFFLINE_DOWNLOADS_EVENT, handleChange);
    };
  }, [loadDownloads]);

  const totalDownloadedBytes = useMemo(
    () => downloads.reduce((sum, item) => sum + (item.sizeBytes || 0), 0),
    [downloads]
  );

  const handleRenewCheck = async () => {
    if (isRenewing) return;
    setIsRenewing(true);
    setRenewNotice(null);
    const ok = await verifyOnlineAndRenew();
    await loadDownloads();
    setIsRenewing(false);
    setRenewNotice(
      ok
        ? `Renewed for ${OFFLINE_LEASE_DAYS} days of offline playback.`
        : 'Still offline — reconnect to the internet to renew downloads.'
    );
  };

  const handleRemove = async (id: string) => {
    await removeOfflineDownload(id);
    await loadDownloads();
  };

  const handleClearAll = async () => {
    await clearAllOfflineDownloads();
    await loadDownloads();
  };

  return (
    <section className="w-full min-h-screen bg-white pt-14">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="h-9 px-3 rounded-[10px] bg-[#f2f2f2] hover:bg-[#e5e5e5] text-[#0f0f0f] text-sm font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Home</span>
            </button>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-[#0f0f0f]">
                Downloads
              </h1>
              <p className="text-xs text-[#606060]">
                Saved inside Buvaki on this browser · Reconnect every {OFFLINE_LEASE_DAYS} days to keep offline access
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRenewCheck}
              disabled={isRenewing}
              className="h-9 px-3.5 rounded-[10px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-xs font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRenewing ? 'animate-spin' : ''}`} />
              <span>Verify online</span>
            </button>
            {downloads.length > 0 && (
              <button
                type="button"
                onClick={handleClearAll}
                className="h-9 px-3.5 rounded-[10px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear all</span>
              </button>
            )}
          </div>
        </div>

        {/* Status & Storage Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-[12px] bg-[#f8f8f8] border border-[#0f0f0f]/10 px-4 py-3 text-xs text-[#0f0f0f]/80">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#0f0f0f]">
            {isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-[#ff235a]" />
            )}
            {isOnline ? 'Online — playback leases stay renewed' : 'Offline — playing saved videos'}
          </span>
          <span className="text-[#0f0f0f]/25">·</span>
          <span className="tabular-nums">
            {downloads.length} {downloads.length === 1 ? 'video' : 'videos'} ({formatBytes(totalDownloadedBytes)})
          </span>
          {storageInfo && storageInfo.quota > 0 && (
            <>
              <span className="text-[#0f0f0f]/25">·</span>
              <span className="tabular-nums text-[#606060]">
                Browser storage: {formatBytes(storageInfo.usage)} / {formatBytes(storageInfo.quota)}
              </span>
            </>
          )}
        </div>

        {renewNotice && (
          <p className="mt-3 text-xs font-medium text-[#0f0f0f]/80">{renewNotice}</p>
        )}

        {/* Download Grid */}
        <div className="mt-6">
          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-2.5" aria-hidden="true">
                  <div className="aspect-video w-full rounded-[10px] bg-[#f2f2f2] animate-pulse" />
                  <div className="h-4 w-4/5 rounded bg-[#f2f2f2] animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-[#f2f2f2] animate-pulse" />
                </div>
              ))}
            </div>
          ) : downloads.length === 0 ? (
            <div className="py-16 text-center max-w-sm mx-auto">
              <div className="w-12 h-12 rounded-[10px] bg-[#f2f2f2] flex items-center justify-center mx-auto mb-3.5">
                <HardDriveDownload className="w-6 h-6 text-[#ff235a]" />
              </div>
              <p className="text-sm font-semibold text-[#0f0f0f]">
                No offline videos yet
              </p>
              <p className="mt-1.5 text-xs text-[#606060] leading-relaxed">
                Open any video and click <strong>Download</strong> to save it inside
                Buvaki for offline viewing on this browser. Downloads stay playable
                as long as you reconnect at least once every {OFFLINE_LEASE_DAYS} days.
              </p>
              <button
                type="button"
                onClick={onBack}
                className="mt-5 h-9 px-4 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium transition-colors"
              >
                Browse videos
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-4 gap-y-8">
              {downloads.map((item) => (
                <DownloadCard
                  key={item.id}
                  item={item}
                  onPlay={() => onSelectPost(offlineMetaToPost(item))}
                  onDelete={() => handleRemove(item.id)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
