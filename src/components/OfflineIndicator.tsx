import React from 'react';
import { HardDriveDownload, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

interface OfflineIndicatorProps {
  onOpenDownloads: () => void;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  onOpenDownloads,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2.5 rounded-[12px] bg-[#0f0f0f] text-white px-3.5 py-2 text-xs font-medium shadow-lg border border-white/10"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#ff235a] shrink-0" />
      <span>You&rsquo;re offline</span>
      <button
        type="button"
        onClick={onOpenDownloads}
        className="ml-1 inline-flex items-center gap-1 rounded-[7px] bg-white/15 hover:bg-white/25 px-2 py-1 text-[11px] font-semibold transition-colors"
      >
        <HardDriveDownload className="w-3 h-3" />
        <span>Downloads</span>
      </button>
    </div>
  );
};
