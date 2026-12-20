import React from 'react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  showText?: boolean;
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({
  size = 'md',
  showText = true,
  className = '',
}) => {
  const sizeMap: Record<string, { icon: string; text: string; gap: string }> = {
    sm: { icon: 'w-7 h-7', text: 'text-xl', gap: 'gap-2' },
    md: { icon: 'w-9 h-9', text: 'text-2xl', gap: 'gap-2.5' },
    lg: { icon: 'w-13 h-13', text: 'text-3xl', gap: 'gap-3' },
    xl: { icon: 'w-20 h-20', text: 'text-4xl', gap: 'gap-3.5' },
  };

  const activeSize = (typeof size === 'string' && sizeMap[size]) ? sizeMap[size] : sizeMap.sm;

  return (
    <div className={`inline-flex items-center ${activeSize.gap} select-none ${className}`}>
      {/* Pink Viewfinder / Play Icon */}
      <div className={`relative flex items-center justify-center shrink-0 ${activeSize.icon}`}>
        <svg
          viewBox="0 0 100 100"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full transform transition-all duration-300 hover:scale-105"
        >
          <path
            d="M 14 28 L 14 14 L 28 14 M 72 14 L 86 14 L 86 28 M 14 72 L 14 86 L 28 86 M 72 86 L 86 86 L 86 72"
            fill="none"
            stroke="#ff235a"
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="24"
            y="24"
            width="52"
            height="52"
            rx="4"
            fill="none"
            stroke="#ff235a"
            strokeWidth="5"
          />
          <path
            d="M 31 36.5 L 69 36.5 M 31 45.5 L 59 45.5 M 31 54.5 L 65 54.5 M 31 63.5 L 51 63.5"
            fill="none"
            stroke="#ff659c"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <path
            d="M 43 36.8 C 43 35.2 44.8 34.2 46.2 35.1 L 66.8 48.3 C 68.1 49.1 68.1 50.9 66.8 51.7 L 46.2 64.9 C 44.8 65.8 43 64.8 43 63.2 Z"
            fill="none"
            stroke="#ff235a"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Brand Typography */}
      {showText && (
        <span className={`font-['Ubuntu',sans-serif] font-bold tracking-tight ${activeSize.text} leading-none drop-shadow-xs`}>
          buvaki
        </span>
      )}
    </div>
  );
};