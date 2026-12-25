import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onInstalledOrAction?: () => void;
  variant?: 'menu' | 'pill';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  onInstalledOrAction,
  variant = 'menu',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleInstall = async () => {
    await install();
    onInstalledOrAction?.();
  };

  if (isInstallable) {
    if (variant === 'pill') {
      return (
        <button
          type="button"
          onClick={handleInstall}
          className="h-9 px-3.5 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>Install app</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={handleInstall}
        className="w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-2.5"
      >
        <Download className="w-4 h-4 text-slate-400" />
        <span>Install Buvaki app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'pill'
              ? 'h-9 px-3.5 rounded-[10px] border border-[#0f0f0f]/15 bg-white hover:bg-[#f2f2f2] text-[#0f0f0f] text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors shrink-0'
              : 'w-full px-4 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 flex items-center gap-2.5'
          }
        >
          <Download className="w-4 h-4 text-slate-400" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-[#0f0f0f]/10 text-[#0f0f0f]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-base font-bold">Install Buvaki on iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="p-1 rounded-lg hover:bg-[#f2f2f2]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-[#0f0f0f]/80 list-decimal pl-5">
                <li>
                  Tap the <strong>Share</strong> button in Safari&rsquo;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Open <strong>Buvaki</strong> from your home screen anytime—even offline.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => {
                  setShowIOSGuide(false);
                  onInstalledOrAction?.();
                }}
                className="mt-5 w-full h-9 rounded-[10px] bg-[#0f0f0f] hover:bg-[#272727] text-white text-sm font-medium transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
