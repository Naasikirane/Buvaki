import React from 'react';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  showText?: boolean;
  className?: string;
}

export const BuvakiMark: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => (
  <svg
    viewBox="0 0 100 100"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    {/* Four outer viewfinder corner brackets */}
    <path
      d="M 9.8 25.5 L 9.8 14.5 Q 9.8 9.8 14.5 9.8 L 25.5 9.8 M 74.5 9.8 L 85.5 9.8 Q 90.2 9.8 90.2 14.5 L 90.2 25.5 M 9.8 74.5 L 9.8 85.5 Q 9.8 90.2 14.5 90.2 L 25.5 90.2 M 74.5 90.2 L 85.5 90.2 Q 90.2 90.2 90.2 85.5 L 90.2 74.5"
      fill="none"
      stroke="#fe1860"
      strokeWidth="5.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Solid rounded square with transparent rounded play cutout */}
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      fill="#fe1860"
      d="M 26 18.75 H 74 A 7.25 7.25 0 0 1 81.25 26 V 74 A 7.25 7.25 0 0 1 74 81.25 H 26 A 7.25 7.25 0 0 1 18.75 74 V 26 A 7.25 7.25 0 0 1 26 18.75 Z M 37.5 36.8 C 37.5 32.5 42.1 29.9 45.8 32.1 L 65.1 45.3 C 68.5 47.4 68.5 52.6 65.1 54.7 L 45.8 67.9 C 42.1 70.1 37.5 67.5 37.5 63.2 Z"
    />
  </svg>
);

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

  const activeSize =
    typeof size === 'string' && sizeMap[size] ? sizeMap[size] : sizeMap.sm;

  return (
    <div className={`inline-flex items-center ${activeSize.gap} select-none ${className}`}>
      <div
        className={`relative flex items-center justify-center shrink-0 ${activeSize.icon}`}
        style={
          typeof size === 'number' ? { width: size, height: size } : undefined
        }
      >
        <BuvakiMark className="w-full h-full transform transition-transform duration-300 hover:scale-105" />
      </div>

      {showText && (
        <span
          className={`font-['Ubuntu',sans-serif] font-bold tracking-tight ${activeSize.text} leading-none drop-shadow-xs`}
        >
          buvaki
        </span>
      )}
    </div>
  );
};