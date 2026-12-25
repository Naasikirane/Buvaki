import React from 'react';

interface NavKawaiiDoodlesProps {
  dark?: boolean;
}

export const NavKawaiiDoodles: React.FC<NavKawaiiDoodlesProps> = ({ dark = false }) => {
  const strokeMain = dark ? '#fb7185' : '#ff235a';
  const strokeSoft = dark ? '#fda4af' : '#f43f5e';
  const fillBlush = dark ? '#fda4af' : '#fecdd3';
  const fillPale = dark ? '#fb7185' : '#ffe4e6';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none absolute inset-y-0 right-0 w-[230px] sm:w-[340px] lg:w-[440px] overflow-hidden z-0 ${
        dark ? 'opacity-[0.22]' : 'opacity-[0.42]'
      }`}
      style={{
        WebkitMaskImage:
          'linear-gradient(to left, rgba(0,0,0,1) 62%, rgba(0,0,0,0) 100%)',
        maskImage:
          'linear-gradient(to left, rgba(0,0,0,1) 62%, rgba(0,0,0,0) 100%)',
      }}
    >
      <svg
        viewBox="0 0 440 56"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMaxYMid slice"
        className="w-full h-full"
      >
        {/* Soft waving dotted trail */}
        <path
          d="M 18 42 Q 40 30 62 40 T 108 36 T 156 44 T 212 34 T 268 42 T 326 32 T 386 41 T 432 34"
          stroke={strokeSoft}
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeDasharray="2 5"
          opacity="0.55"
        />

        {/* Little smiling heart (left-side accent) */}
        <g transform="translate(36, 12) rotate(-10)">
          <path
            d="M 10 18 C 10 18 2 13 2 7.5 C 2 4.5 4.2 2.5 6.8 2.5 C 8.4 2.5 9.4 3.4 10 4.5 C 10.6 3.4 11.6 2.5 13.2 2.5 C 15.8 2.5 18 4.5 18 7.5 C 18 13 10 18 10 18 Z"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="7.2" cy="8.8" r="0.85" fill={strokeMain} />
          <circle cx="12.8" cy="8.8" r="0.85" fill={strokeMain} />
          <path
            d="M 8.6 10.8 Q 10 12.1 11.4 10.8"
            stroke={strokeMain}
            strokeWidth="1"
            strokeLinecap="round"
          />
        </g>

        {/* Tiny 4-point sparkle */}
        <path
          d="M 74 10 L 75.2 13.5 L 78.7 14.7 L 75.2 15.9 L 74 19.4 L 72.8 15.9 L 69.3 14.7 L 72.8 13.5 Z"
          fill={fillBlush}
          stroke={strokeSoft}
          strokeWidth="0.9"
          strokeLinejoin="round"
        />

        {/* Kawaii happy cloud peeking from top */}
        <g transform="translate(88, 22) rotate(3)">
          <path
            d="M 10 21 C 5.5 21 2 18 2 14 C 2 10.5 4.7 7.8 8.2 7.5 C 9.4 4.2 12.7 2 16.5 2 C 20.9 2 24.6 5.2 25.1 9.4 C 28 9.9 30.2 12.2 30.2 15.1 C 30.2 18.4 27.5 21 24 21 Z"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <ellipse cx="10.8" cy="14.6" rx="1.7" ry="1.05" fill={fillBlush} />
          <ellipse cx="21.4" cy="14.6" rx="1.7" ry="1.05" fill={fillBlush} />
          <circle cx="13" cy="12.6" r="0.9" fill={strokeMain} />
          <circle cx="19.2" cy="12.6" r="0.9" fill={strokeMain} />
          <path
            d="M 14.6 14.5 Q 16.1 16 17.6 14.5"
            stroke={strokeMain}
            strokeWidth="1"
            strokeLinecap="round"
          />
        </g>

        {/* Tiny ribbon / bow */}
        <g transform="translate(132, 6) rotate(-8)">
          <path
            d="M 11 6 C 7 2 1 3 1.5 7 C 2 10.5 7 9.5 11 6 Z"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M 11 6 C 15 2 21 3 20.5 7 C 20 10.5 15 9.5 11 6 Z"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle cx="11" cy="6" r="2" fill={fillBlush} stroke={strokeMain} strokeWidth="1.15" />
          <path d="M 9.6 7.8 L 7.8 12.2 M 12.4 7.8 L 14.2 12.2" stroke={strokeMain} strokeWidth="1.15" strokeLinecap="round" />
        </g>

        {/* Smiling cat-ear mini TV (nod to Buvaki video) */}
        <g transform="translate(160, 17) rotate(5)">
          <path
            d="M 6 9 L 4.5 2.5 L 11 6.5 L 19 6.5 L 25.5 2.5 L 24 9"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="2"
            y="8"
            width="26"
            height="19"
            rx="6"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.35"
          />
          <ellipse cx="8.6" cy="19.5" rx="1.7" ry="1.05" fill={fillBlush} />
          <ellipse cx="21.4" cy="19.5" rx="1.7" ry="1.05" fill={fillBlush} />
          <path
            d="M 9.5 16.5 Q 10.8 14.8 12.1 16.5"
            stroke={strokeMain}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <path
            d="M 17.9 16.5 Q 19.2 14.8 20.5 16.5"
            stroke={strokeMain}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <path
            d="M 13.4 18.8 Q 15 20.4 16.6 18.8"
            stroke={strokeMain}
            strokeWidth="1.05"
            strokeLinecap="round"
          />
        </g>

        {/* Mini floating hearts */}
        <path
          d="M 205 14 C 205 14 201 11.4 201 8.8 C 201 7.2 202.2 6.2 203.5 6.2 C 204.3 6.2 204.8 6.7 205 7.2 C 205.2 6.7 205.7 6.2 206.5 6.2 C 207.8 6.2 209 7.2 209 8.8 C 209 11.4 205 14 205 14 Z"
          fill={fillBlush}
          stroke={strokeSoft}
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <path
          d="M 218 44 C 218 44 214.5 41.8 214.5 39.5 C 214.5 38.2 215.5 37.3 216.7 37.3 C 217.4 37.3 217.8 37.7 218 38.2 C 218.2 37.7 218.6 37.3 219.3 37.3 C 220.5 37.3 221.5 38.2 221.5 39.5 C 221.5 41.8 218 44 218 44 Z"
          fill={fillPale}
          stroke={strokeMain}
          strokeWidth="1"
          strokeLinejoin="round"
        />

        {/* Cute smiling blossom / flower */}
        <g transform="translate(230, 8) rotate(-12)">
          <circle cx="11" cy="5.2" r="3.6" fill={fillPale} stroke={strokeMain} strokeWidth="1.2" />
          <circle cx="16.5" cy="9.2" r="3.6" fill={fillPale} stroke={strokeMain} strokeWidth="1.2" />
          <circle cx="14.4" cy="15.7" r="3.6" fill={fillPale} stroke={strokeMain} strokeWidth="1.2" />
          <circle cx="7.6" cy="15.7" r="3.6" fill={fillPale} stroke={strokeMain} strokeWidth="1.2" />
          <circle cx="5.5" cy="9.2" r="3.6" fill={fillPale} stroke={strokeMain} strokeWidth="1.2" />
          <circle cx="11" cy="11" r="4.2" fill={fillBlush} stroke={strokeMain} strokeWidth="1.15" />
          <circle cx="9.6" cy="10.4" r="0.7" fill={strokeMain} />
          <circle cx="12.4" cy="10.4" r="0.7" fill={strokeMain} />
          <path d="M 9.8 12 Q 11 13.1 12.2 12" stroke={strokeMain} strokeWidth="0.9" strokeLinecap="round" />
        </g>

        {/* Smiling kawaii star */}
        <g transform="translate(274, 21) rotate(8)">
          <path
            d="M 13 1 L 16.3 8.2 L 24 9.1 L 18.2 14.3 L 19.8 22 L 13 18 L 6.2 22 L 7.8 14.3 L 2 9.1 L 9.7 8.2 Z"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <circle cx="10.6" cy="12" r="0.85" fill={strokeMain} />
          <circle cx="15.4" cy="12" r="0.85" fill={strokeMain} />
          <path
            d="M 11.7 13.9 Q 13 15 14.3 13.9"
            stroke={strokeMain}
            strokeWidth="0.95"
            strokeLinecap="round"
          />
        </g>

        {/* Small musical note & sparkles */}
        <g transform="translate(313, 6) rotate(11)">
          <path
            d="M 6 14 V 3.5 L 14 2 V 12"
            stroke={strokeMain}
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <ellipse cx="4.2" cy="14.5" rx="2.3" ry="1.7" transform="rotate(-18 4.2 14.5)" fill={fillBlush} stroke={strokeMain} strokeWidth="1.1" />
          <ellipse cx="12.2" cy="12.5" rx="2.3" ry="1.7" transform="rotate(-18 12.2 12.5)" fill={fillBlush} stroke={strokeMain} strokeWidth="1.1" />
        </g>

        {/* Tiny peeking bunny puff on far right */}
        <g transform="translate(340, 20) rotate(-4)">
          <path
            d="M 9 13 C 6.5 4 9 1 11.5 2 C 13.5 2.8 13.8 7 13.5 11"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <path
            d="M 19.5 11 C 19.2 7 19.5 2.8 21.5 2 C 24 1 26.5 4 24 13"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.25"
            strokeLinecap="round"
          />
          <ellipse
            cx="16.5"
            cy="20"
            rx="10.5"
            ry="8.5"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.3"
          />
          <ellipse cx="10.6" cy="21" rx="1.6" ry="0.95" fill={fillBlush} />
          <ellipse cx="22.4" cy="21" rx="1.6" ry="0.95" fill={fillBlush} />
          <circle cx="13.1" cy="18.6" r="0.9" fill={strokeMain} />
          <circle cx="19.9" cy="18.6" r="0.9" fill={strokeMain} />
          <path
            d="M 14.9 20.6 Q 15.7 21.5 16.5 20.6 Q 17.3 21.5 18.1 20.6"
            stroke={strokeMain}
            strokeWidth="1"
            strokeLinecap="round"
          />
        </g>

        {/* Little corner bow / heart + sparkles on far right edge */}
        <g transform="translate(384, 5) rotate(9)">
          <path
            d="M 12 20 C 12 20 3 14.2 3 8 C 3 4.8 5.4 2.6 8.2 2.6 C 9.9 2.6 11.2 3.5 12 4.8 C 12.8 3.5 14.1 2.6 15.8 2.6 C 18.6 2.6 21 4.8 21 8 C 21 14.2 12 20 12 20 Z"
            fill={fillPale}
            stroke={strokeMain}
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <path
            d="M 8.6 9 Q 9.7 7.6 10.8 9 M 13.2 9 Q 14.3 7.6 15.4 9"
            stroke={strokeMain}
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <path d="M 10.7 11.4 Q 12 12.6 13.3 11.4" stroke={strokeMain} strokeWidth="1" strokeLinecap="round" />
        </g>

        {/* Extra 4-point sparkles & tiny dots */}
        <path
          d="M 418 18 L 419.5 22 L 423.5 23.5 L 419.5 25 L 418 29 L 416.5 25 L 412.5 23.5 L 416.5 22 Z"
          fill={fillBlush}
          stroke={strokeSoft}
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
        <path
          d="M 263 8 L 263.9 10.6 L 266.5 11.5 L 263.9 12.4 L 263 15 L 262.1 12.4 L 259.5 11.5 L 262.1 10.6 Z"
          fill={fillBlush}
          stroke={strokeSoft}
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
        <path
          d="M 402 38 L 403 40.8 L 405.8 41.8 L 403 42.8 L 402 45.6 L 401 42.8 L 398.2 41.8 L 401 40.8 Z"
          fill={fillPale}
          stroke={strokeMain}
          strokeWidth="0.9"
          strokeLinejoin="round"
        />

        {/* Delicate floating dots */}
        <circle cx="58" cy="34" r="1.4" fill={fillBlush} />
        <circle cx="126" cy="43" r="1.7" fill={fillBlush} />
        <circle cx="152" cy="14" r="1.3" fill={strokeSoft} opacity="0.6" />
        <circle cx="196" cy="46" r="1.5" fill={fillBlush} />
        <circle cx="258" cy="45" r="1.4" fill={strokeSoft} opacity="0.55" />
        <circle cx="305" cy="38" r="1.6" fill={fillBlush} />
        <circle cx="333" cy="47" r="1.3" fill={strokeSoft} opacity="0.5" />
        <circle cx="378" cy="43" r="1.8" fill={fillBlush} />
        <circle cx="428" cy="10" r="1.4" fill={strokeSoft} opacity="0.55" />
        <circle cx="429" cy="45" r="1.5" fill={fillBlush} />

        {/* Little hand-drawn curly loop accent */}
        <path
          d="M 104 9 C 107 6 112 7 112 10.5 C 112 13 108 13.2 107.5 11 C 107 8.5 111.5 6.5 116 9"
          stroke={strokeSoft}
          strokeWidth="1.1"
          strokeLinecap="round"
          opacity="0.7"
        />
        <path
          d="M 366 13 C 369 10 374 11 373.5 14.5 C 373 16.5 370 16.5 369.8 14.5"
          stroke={strokeSoft}
          strokeWidth="1.05"
          strokeLinecap="round"
          opacity="0.7"
        />
      </svg>
    </div>
  );
};
