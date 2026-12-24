'use client';

import Image from 'next/image';
import { CheckCircleIcon } from '../BrandMark';
import { Reveal3D } from '../Reveal3D';
import { Tilt3DCard } from '../Tilt3DCard';
import { PLANE_COMPARISON } from './howItWorksData';

export function SignalingVsMediaSection() {
  return (
    <section
      aria-labelledby="planes-heading"
      className="bg-gradient-to-b from-white via-[#F5F8FF]/70 to-white py-12 sm:py-14"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
              Architectural Separation
            </span>
            <h2
              id="planes-heading"
              className="mt-3 text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
            >
              Why signaling never sees your screen.
            </h2>
            <p className="mt-2 text-balance text-[14.5px] leading-relaxed text-rx-body">
              RemoteX strictly separates lightweight session coordination from encrypted desktop
              media transport.
            </p>
          </div>
        </Reveal3D>

        <div className="relative mt-9 grid gap-6 lg:grid-cols-2 lg:gap-8">
          {/* Subtle animated beam connecting the two planes on desktop */}
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 z-20 hidden -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#BFDBFE] bg-white px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.06em] text-rx-blue shadow-[0_10px_24px_-8px_rgba(21,94,239,0.3)] lg:flex"
            aria-hidden="true"
          >
            Isolated
          </div>

          {PLANE_COMPARISON.map((plane, idx) => (
            <Reveal3D key={plane.id} delayMs={idx * 100} className="h-full">
              <Tilt3DCard
                as="article"
                maxTilt={4.5}
                className="rx-neo-glass-card flex h-full flex-col rounded-2xl p-6 sm:p-7"
              >
                <div className="relative z-10 flex h-full flex-col [transform-style:preserve-3d]">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                          plane.guaranteeTone === 'emerald'
                            ? 'border-emerald-200 bg-emerald-50 text-rx-success'
                            : 'border-[#BFDBFE] bg-[#EFF6FF] text-rx-blue'
                        }`}
                      >
                        {plane.badge}
                      </span>
                      <h3 className="mt-2.5 text-[20px] font-bold tracking-tight text-rx-navy">
                        {plane.title}
                      </h3>
                      <p className="mt-0.5 text-[12px] font-semibold text-rx-blue">
                        {plane.protocol}
                      </p>
                    </div>
                    <div className="shrink-0 [transform:translateZ(20px)]">
                      <Image
                        src={plane.icon}
                        alt={plane.iconAlt}
                        width={64}
                        height={64}
                        unoptimized
                        className="h-14 w-14 select-none object-contain drop-shadow-[0_12px_18px_rgba(21,94,239,0.24)] sm:h-16 sm:w-16"
                      />
                    </div>
                  </div>

                  <p className="mt-3.5 text-[13.5px] leading-relaxed text-rx-body">
                    {plane.description}
                  </p>

                  <ul className="mt-5 space-y-2.5">
                    {plane.bullets.map((bullet) => (
                      <li
                        key={bullet}
                        className="flex items-start gap-2.5 text-[13px] font-medium text-rx-navy"
                      >
                        <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-blue" />
                        <span>{bullet}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-auto pt-5">
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-[12px] font-semibold ${
                        plane.guaranteeTone === 'emerald'
                          ? 'border-emerald-200/80 bg-emerald-50/70 text-emerald-800'
                          : 'border-[#BFDBFE]/80 bg-[#EFF6FF]/80 text-rx-blue'
                      }`}
                    >
                      {plane.guarantee}
                    </div>
                  </div>
                </div>
              </Tilt3DCard>
            </Reveal3D>
          ))}
        </div>
      </div>
    </section>
  );
}
