'use client';

import { CheckCircleIcon } from '../BrandMark';
import { Reveal3D } from '../Reveal3D';
import { Tilt3DCard } from '../Tilt3DCard';
import { ENFORCED_GUARANTEES, EXPLICIT_NON_GOALS } from './securityData';

function ShieldCrossIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      className={className}
      aria-hidden="true"
    >
      <path
        d="M10 2.5l6 2.5v4.5c0 3.7-2.6 6.8-6 8-3.4-1.2-6-4.3-6-8V5l6-2.5z"
        strokeLinejoin="round"
      />
      <path d="M7.8 7.8l4.4 4.4M12.2 7.8l-4.4 4.4" strokeLinecap="round" />
    </svg>
  );
}

export function PrivacyBoundariesSection() {
  return (
    <section
      aria-labelledby="boundaries-heading"
      className="bg-gradient-to-b from-white via-[#F5F8FF]/70 to-white py-12 sm:py-14"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
              Privacy Guarantees
            </span>
            <h2
              id="boundaries-heading"
              className="mt-3 text-balance text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
            >
              What RemoteX enforces &mdash; and what it refuses to do.
            </h2>
            <p className="mt-2 text-balance text-[14.5px] leading-relaxed text-rx-body">
              Clear engineering boundaries verified directly in the repository — zero marketing
              exaggeration.
            </p>
          </div>
        </Reveal3D>

        <div className="mt-9 grid gap-6 lg:grid-cols-2">
          <Reveal3D delayMs={0} className="h-full">
            <Tilt3DCard
              as="article"
              maxTilt={4.5}
              className="rx-neo-glass-card flex h-full flex-col rounded-2xl p-6 sm:p-7"
            >
              <div className="relative z-10">
                <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-rx-success">
                  Implemented Controls
                </span>
                <h3 className="mt-2.5 text-[20px] font-bold tracking-tight text-rx-navy">
                  Enforced by Architecture
                </h3>
                <ul className="mt-5 space-y-3">
                  {ENFORCED_GUARANTEES.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2.5 text-[13.5px] font-medium text-rx-navy"
                    >
                      <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-success" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Tilt3DCard>
          </Reveal3D>

          <Reveal3D delayMs={100} className="h-full">
            <Tilt3DCard
              as="article"
              maxTilt={4.5}
              className="rx-neo-glass-card flex h-full flex-col rounded-2xl p-6 sm:p-7"
            >
              <div className="relative z-10">
                <span className="inline-flex rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2.5 py-0.5 text-[10.5px] font-semibold text-rx-blue">
                  Hard Boundaries
                </span>
                <h3 className="mt-2.5 text-[20px] font-bold tracking-tight text-rx-navy">
                  Explicitly Never Done
                </h3>
                <ul className="mt-5 space-y-3">
                  {EXPLICIT_NON_GOALS.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2.5 text-[13.5px] font-medium text-rx-navy"
                    >
                      <ShieldCrossIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-blue" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Tilt3DCard>
          </Reveal3D>
        </div>
      </div>
    </section>
  );
}
