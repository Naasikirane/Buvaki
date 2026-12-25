import React, { useMemo } from 'react';
import { isBejieOnlyComment, parseCommentWithBejies } from '../lib/bejies';

interface BejieTextProps {
  text: string;
  compact?: boolean;
}

export const BejieText: React.FC<BejieTextProps> = ({ text, compact = false }) => {
  const segments = useMemo(() => parseCommentWithBejies(text), [text]);
  const { bejieOnly, count } = useMemo(() => isBejieOnlyComment(segments), [segments]);

  if (segments.length === 0) return null;

  // Sticker-sized when the comment is just 1–4 Bejies with no extra text
  const useStickerSize = !compact && bejieOnly && count <= 4;
  const imgClass = compact
    ? 'inline-block w-6 h-6 object-contain align-middle -translate-y-[2px] mx-0.5 select-none'
    : useStickerSize
    ? 'inline-block w-11 h-11 object-contain align-middle mr-1 select-none'
    : 'inline-block w-7 h-7 object-contain align-middle -translate-y-[2px] mx-0.5 -my-0.5 select-none';

  return (
    <>
      {segments.map((seg, i) =>
        seg.type === 'text' ? (
          <React.Fragment key={i}>{seg.value}</React.Fragment>
        ) : (
          <img
            key={`${seg.bejie.id}-${i}`}
            src={seg.bejie.src}
            alt={seg.bejie.label}
            data-tooltip={seg.bejie.label}
            data-tooltip-placement="top"
            draggable={false}
            loading="lazy"
            decoding="async"
            className={imgClass}
          />
        )
      )}
    </>
  );
};
