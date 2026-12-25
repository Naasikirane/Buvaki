import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  BEJIE_FACES,
  BEJIE_HANDS,
  BEJIE_ITEMS,
  BejieItem,
  BejiePack,
} from '../lib/bejies';

interface BejiePickerProps {
  onSelect: (bejie: BejieItem) => void;
  onClose: () => void;
  anchorRef?: React.RefObject<HTMLElement | null>;
}

const PACK_TABS: { id: BejiePack; label: string; icon: string }[] = [
  { id: 'faces', label: 'Faces', icon: '/bejies/bejie_cute.png' },
  { id: 'hands', label: 'Hands', icon: '/bejies/bejie_hand_peace.png' },
  { id: 'items', label: 'Items', icon: '/bejies/bejie_item_crown.png' },
];

export const BejiePicker: React.FC<BejiePickerProps> = ({
  onSelect,
  onClose,
  anchorRef,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [activePack, setActivePack] = useState<BejiePack>('faces');

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, anchorRef]);

  const items =
    activePack === 'faces'
      ? BEJIE_FACES
      : activePack === 'hands'
      ? BEJIE_HANDS
      : BEJIE_ITEMS;

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-label="Bejies emoji picker"
      className="absolute bottom-12 right-0 z-40 w-[308px] sm:w-[324px] rounded-[14px] bg-white border border-[#0f0f0f]/12 shadow-[0_14px_38px_rgba(0,0,0,0.16)] p-3 select-none"
    >
      {/* Header with Pack Tabs */}
      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-[#0f0f0f]/8">
        <div role="tablist" aria-label="Bejie packs" className="flex items-center gap-1">
          {PACK_TABS.map((tab) => {
            const isActive = activePack === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActivePack(tab.id)}
                className={`h-7 px-2.5 rounded-[8px] inline-flex items-center gap-1.5 text-[12px] font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#ff235a]/10 text-[#0f0f0f]'
                    : 'text-[#606060] hover:text-[#0f0f0f] hover:bg-[#f2f2f2]'
                }`}
              >
                <img
                  src={tab.icon}
                  alt=""
                  aria-hidden="true"
                  className="w-4 h-4 object-contain"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Bejies picker"
          data-tooltip="Close"
          data-tooltip-placement="top"
          className="w-6 h-6 rounded-[6px] flex items-center justify-center text-[#606060] hover:text-[#0f0f0f] hover:bg-[#f2f2f2] transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 5×5 Bejie Sticker Grid */}
      <div className="grid grid-cols-5 gap-1">
        {items.map((bejie) => (
          <button
            key={bejie.id}
            type="button"
            onClick={() => onSelect(bejie)}
            aria-label={bejie.label}
            data-tooltip={bejie.label}
            data-tooltip-placement="top"
            className="group aspect-square rounded-[10px] flex items-center justify-center p-1 hover:bg-[#ff235a]/8 active:scale-95 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ff235a]/50"
          >
            <img
              src={bejie.src}
              alt={bejie.label}
              draggable={false}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-contain transition-transform duration-150 group-hover:scale-110"
            />
          </button>
        ))}
      </div>
    </div>
  );
};
