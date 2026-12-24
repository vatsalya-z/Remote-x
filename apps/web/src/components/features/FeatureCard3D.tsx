'use client';

import Link from 'next/link';
import { Tilt3DCard } from '../Tilt3DCard';
import { Feature3DIcon } from './Feature3DIcon';
import type { FeatureItem } from './featuresData';

interface FeatureCard3DProps {
  feature: FeatureItem;
}

export function FeatureCard3D({ feature }: FeatureCard3DProps) {
  return (
    <Tilt3DCard
      as="article"
      maxTilt={6}
      className="rx-neo-glass-card rx-feature-card group h-full rounded-2xl p-5"
    >
      <Link
        href={feature.href}
        aria-label={`${feature.title} — ${feature.linkLabel}`}
        className="relative z-10 flex h-full items-start gap-4 focus-visible:outline-none [transform-style:preserve-3d]"
      >
        <div className="shrink-0 pt-0.5 [transform:translateZ(26px)]">
          <Feature3DIcon icon={feature.icon} />
        </div>

        <div className="flex min-w-0 flex-1 flex-col [transform:translateZ(14px)]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-[16px] font-bold leading-snug text-rx-navy transition-colors group-hover:text-rx-blue">
              {feature.title}
            </h3>
            {feature.status ? (
              <span
                className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                  feature.status === 'Coming Soon'
                    ? 'border-[#CBD5E1] bg-[#EEF2F6] text-[#475467]'
                    : 'border-[#BFDBFE] bg-[#EFF6FF] text-rx-blue'
                }`}
              >
                {feature.status}
              </span>
            ) : null}
          </div>

          <p className="mt-1.5 text-[13px] leading-[1.55] text-rx-body">{feature.description}</p>

          <div className="mt-auto flex items-end justify-between gap-2 pt-3">
            <span className="text-[11px] font-medium text-rx-muted">{feature.details}</span>
            <span
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[#DCE6F8] bg-white text-rx-blue shadow-sm transition-all duration-200 group-hover:translate-x-1 group-hover:border-[#93C5FD] group-hover:bg-rx-blue group-hover:text-white"
              aria-hidden="true"
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                className="h-3.5 w-3.5"
              >
                <path d="M3 8h10M9 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </div>
        </div>
      </Link>
    </Tilt3DCard>
  );
}
