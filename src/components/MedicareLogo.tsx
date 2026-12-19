interface BrandLogoProps {
  inverted?: boolean;
  compact?: boolean;
}

export function MedicareLogo({ inverted = false, compact = false }: BrandLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      {/* Official Barbershopstyle Emblem: Classic Red/White/Blue Barber Pole & Crossed Shears */}
      <svg
        width="36"
        height="36"
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="w-9 h-9 shrink-0"
      >
        <defs>
          <clipPath id="bs-pole-clip">
            <rect x="15.5" y="10.5" width="9" height="19" rx="1.2" />
          </clipPath>
        </defs>

        {/* Outer Crest Ring */}
        <circle
          cx="20"
          cy="20"
          r="18"
          fill={inverted ? '#0E2144' : '#FFFFFF'}
          stroke={inverted ? '#E2E8F0' : '#132B54'}
          strokeWidth="2.2"
        />
        <circle
          cx="20"
          cy="20"
          r="15.2"
          stroke="#C82333"
          strokeWidth="1.1"
          strokeOpacity="0.9"
        />

        {/* Subtle crossed shears behind pole */}
        <path
          d="M10.5 27.5L28.5 11.5M29.5 27.5L11.5 11.5"
          stroke={inverted ? '#94A3B8' : '#1E4E8C'}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeOpacity="0.65"
        />
        <circle
          cx="10.2"
          cy="28.2"
          r="2.1"
          stroke={inverted ? '#CBD5E1' : '#132B54'}
          strokeWidth="1.4"
        />
        <circle
          cx="29.8"
          cy="28.2"
          r="2.1"
          stroke={inverted ? '#CBD5E1' : '#132B54'}
          strokeWidth="1.4"
        />

        {/* Barber Pole Cylinder (White base + Red & Navy Diagonal Stripes) */}
        <rect
          x="15.5"
          y="10.5"
          width="9"
          height="19"
          rx="1.2"
          fill="#FFFFFF"
          stroke="#132B54"
          strokeWidth="1.3"
        />
        <g clipPath="url(#bs-pole-clip)">
          <path d="M12 16L27 8.5V12.2L12 19.7V16Z" fill="#C82333" />
          <path d="M12 22.5L27 15V18.7L12 26.2V22.5Z" fill="#132B54" />
          <path d="M12 29L27 21.5V25.2L12 32.7V29Z" fill="#C82333" />
          <path d="M12 10L24 4V7.4L12 13.4V10Z" fill="#132B54" />
        </g>
        <rect
          x="15.5"
          y="10.5"
          width="9"
          height="19"
          rx="1.2"
          stroke="#132B54"
          strokeWidth="1.2"
        />

        {/* Pole Metallic Top & Bottom Caps */}
        <path
          d="M15.8 10.5C15.8 8.3 17.7 7 20 7C22.3 7 24.2 8.3 24.2 10.5H15.8Z"
          fill="#E2E8F0"
          stroke="#132B54"
          strokeWidth="1.2"
        />
        <rect x="14.4" y="9.8" width="11.2" height="1.8" rx="0.9" fill="#132B54" />
        <rect x="14.4" y="28.4" width="11.2" height="1.8" rx="0.9" fill="#132B54" />
        <path
          d="M15.8 29.8C15.8 31.8 17.7 33 20 33C22.3 33 24.2 31.8 24.2 29.8H15.8Z"
          fill="#E2E8F0"
          stroke="#132B54"
          strokeWidth="1.2"
        />
      </svg>

      {!compact && (
        <span className="text-lg font-extrabold tracking-tight leading-none">
          <span className={inverted ? 'text-[#FF5A67]' : 'text-[#C82333]'}>BARBERSHOP</span>
          <span className={inverted ? 'text-white' : 'text-[#132B54]'}>STYLE</span>
        </span>
      )}
    </span>
  );
}

export const BarbershopLogo = MedicareLogo;
