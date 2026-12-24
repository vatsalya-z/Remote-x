import Image from 'next/image';
import type { FeatureIconId } from './featuresData';

const RASTER_3D_ICONS: Partial<Record<FeatureIconId, { src: string; alt: string }>> = {
  monitor: {
    src: '/images/icon-3d-monitor.webp',
    alt: '3D glossy remote desktop monitor with cursor',
  },
  chip: {
    src: '/images/icon-3d-chip.webp',
    alt: '3D stacked performance microchip with golden lightning bolt',
  },
  shield: {
    src: '/images/icon-3d-shield.webp',
    alt: '3D frosted crystal security shield with padlock',
  },
  folder: {
    src: '/images/icon-3d-folder.webp',
    alt: '3D crystal-blue file transfer folder',
  },
  clipboard: {
    src: '/images/icon-3d-clipboard.webp',
    alt: '3D frosted glass clipboard icon',
  },
  monitors: {
    src: '/images/icon-3d-monitors.webp',
    alt: '3D dual desktop monitors icon',
  },
  gear: {
    src: '/images/icon-3d-gear.webp',
    alt: '3D sapphire crystal precision gear icon',
  },
};

export function Feature3DIcon({ icon }: { icon: FeatureIconId }) {
  const raster = RASTER_3D_ICONS[icon];
  if (raster) {
    return (
      <div
        className={`relative flex h-16 w-16 items-center justify-center transition-transform duration-300 group-hover:scale-110 ${
          icon === 'gear' ? 'group-hover:rotate-12' : 'group-hover:-translate-y-0.5'
        }`}
      >
        <Image
          src={raster.src}
          alt={raster.alt}
          width={68}
          height={68}
          unoptimized
          sizes="64px"
          className="h-16 w-16 select-none object-contain drop-shadow-[0_10px_18px_rgba(21,94,239,0.22)]"
        />
      </div>
    );
  }

  if (icon === 'headset') {
    return (
      <div className="flex h-16 w-16 items-center justify-center transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-110">
        <svg
          viewBox="0 0 64 64"
          fill="none"
          className="h-15 w-15 drop-shadow-[0_10px_16px_rgba(21,94,239,0.26)]"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id="rx-hs-band"
              x1="12"
              y1="8"
              x2="52"
              y2="40"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#E2E8F0" />
              <stop offset="35%" stopColor="#60A5FA" />
              <stop offset="70%" stopColor="#1D4ED8" />
              <stop offset="100%" stopColor="#1E3A8A" />
            </linearGradient>
            <radialGradient id="rx-hs-cup" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#93C5FD" />
              <stop offset="45%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#1E3A8A" />
            </radialGradient>
            <linearGradient id="rx-hs-metal" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="50%" stopColor="#94A3B8" />
              <stop offset="100%" stopColor="#334155" />
            </linearGradient>
          </defs>
          <ellipse cx="32" cy="55" rx="17" ry="3.5" fill="#155EEF" opacity="0.18" />
          <path
            d="M15 33c0-10 7.6-18 17-18s17 8 17 18"
            stroke="url(#rx-hs-band)"
            strokeWidth="6"
            strokeLinecap="round"
          />
          <path
            d="M17 28c1.5-6.5 7.4-11 15-11 7.6 0 13.5 4.5 15 11"
            stroke="#FFFFFF"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.55"
          />
          <rect x="9.5" y="28" width="10.5" height="18" rx="5.2" fill="url(#rx-hs-cup)" />
          <rect
            x="17"
            y="30"
            width="3.5"
            height="14"
            rx="1.7"
            fill="url(#rx-hs-metal)"
            opacity="0.85"
          />
          <rect x="44" y="28" width="10.5" height="18" rx="5.2" fill="url(#rx-hs-cup)" />
          <rect
            x="43.5"
            y="30"
            width="3.5"
            height="14"
            rx="1.7"
            fill="url(#rx-hs-metal)"
            opacity="0.85"
          />
          <path
            d="M49 45c0 4.5-4.5 7.2-11 7.2h-4.5"
            stroke="url(#rx-hs-metal)"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <ellipse cx="31.5" cy="52.2" rx="4.2" ry="2.8" fill="url(#rx-hs-cup)" />
          <circle cx="30.5" cy="51.3" r="1" fill="#FFFFFF" opacity="0.7" />
        </svg>
      </div>
    );
  }

  return (
    <div className="flex h-16 w-16 items-center justify-center transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:scale-105">
      <svg
        viewBox="0 0 64 64"
        fill="none"
        className="h-16 w-16 drop-shadow-[0_10px_18px_rgba(21,94,239,0.22)]"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="rx-pl-glass" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="55%" stopColor="#EFF6FF" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#BFDBFE" stopOpacity="0.92" />
          </linearGradient>
        </defs>
        <ellipse cx="32" cy="53" rx="24" ry="3.8" fill="#155EEF" opacity="0.16" />
        <g transform="rotate(-6 14 31)">
          <rect
            x="5"
            y="17"
            width="18"
            height="26"
            rx="5.5"
            fill="url(#rx-pl-glass)"
            stroke="#BFDBFE"
            strokeWidth="1.4"
          />
          <path
            d="M9.5 25.5l4-.6v4h-4v-3.4zm4.8-.7l4.4-.6v4.7h-4.4v-4.1zm-4.8 4.9h4v4l-4-.6v-3.4zm4.8 0h4.4v4.7l-4.4-.6v-4.1z"
            fill="#0EA5E9"
          />
        </g>
        <g transform="rotate(6 50 31)">
          <rect
            x="41"
            y="17"
            width="18"
            height="26"
            rx="5.5"
            fill="url(#rx-pl-glass)"
            stroke="#BFDBFE"
            strokeWidth="1.4"
          />
          <circle cx="50" cy="27.2" r="3.6" fill="#0F172A" />
          <ellipse cx="50" cy="33.5" rx="4.4" ry="3.5" fill="#F59E0B" />
          <circle cx="48.8" cy="26.4" r="0.85" fill="#FFFFFF" />
          <circle cx="51.2" cy="26.4" r="0.85" fill="#FFFFFF" />
        </g>
        <rect
          x="22"
          y="11"
          width="20"
          height="32"
          rx="6"
          fill="#FFFFFF"
          stroke="#93C5FD"
          strokeWidth="1.6"
        />
        <rect x="23.5" y="12.5" width="17" height="10" rx="4.5" fill="#EFF6FF" opacity="0.7" />
        <path
          d="M35 27.6c0-1.6 1.3-2.4 1.4-2.5-.8-1.1-1.9-1.3-2.3-1.3-1-.1-1.9.6-2.4.6-.5 0-1.2-.6-2-.6-1 0-2 .6-2.6 1.6-1.1 1.9-.3 4.8.8 6.3.5.7 1.1 1.6 1.9 1.5.8 0 1.1-.5 2-.5.9 0 1.2.5 2 .5.8 0 1.4-.8 1.9-1.5.6-.8.8-1.6.8-1.6 0 0-1.5-.6-1.5-2.5zM33.3 22.3c.4-.5.7-1.3.6-2-.7 0-1.4.4-1.9 1-.4.5-.7 1.2-.6 1.9.7.1 1.5-.3 1.9-.9z"
          fill="#0F172A"
        />
      </svg>
    </div>
  );
}
