'use client';

import gsap from 'gsap';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { CheckCircleIcon } from '../BrandMark';
import { usePrefersReducedMotion } from '../features/WebGLGuard';
import { Tilt3DCard } from '../Tilt3DCard';
import { DEFENSE_LAYERS } from './securityData';

export function DefenseLayersInteractive() {
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  const activeLayer = DEFENSE_LAYERS[activeIndex]!;

  useEffect(() => {
    if (reducedMotion || !panelRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.rx-sec-step-anim',
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.42,
          stagger: 0.05,
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        },
      );
    }, panelRef);
    return () => ctx.revert();
  }, [activeIndex, reducedMotion]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = DEFENSE_LAYERS.length;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (index + 1) % count;
      setActiveIndex(next);
      tabRefs.current[next]?.focus();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = (index - 1 + count) % count;
      setActiveIndex(prev);
      tabRefs.current[prev]?.focus();
    }
  };

  return (
    <section
      id="defense-layers"
      aria-labelledby="defense-layers-heading"
      className="bg-white py-12 sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex rounded-full border border-[#DBEAFE] bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
            Defense in Depth
          </span>
          <h2
            id="defense-layers-heading"
            className="mt-3 text-balance text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
          >
            Five independent layers protecting every session.
          </h2>
          <p className="mt-2 text-balance text-[14.5px] leading-relaxed text-rx-body">
            Inspect each implemented control — from device key generation to encrypted media
            transport and database isolation.
          </p>
        </div>

        {/* Keyboard-accessible horizontal tab bar (left-aligned below lg to avoid clipping) */}
        <div
          role="tablist"
          aria-label="RemoteX security defense layers"
          className="rx-no-scrollbar mt-8 flex items-center justify-start gap-2.5 overflow-x-auto py-2 lg:justify-center"
        >
          {DEFENSE_LAYERS.map((layer, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={layer.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`layer-tab-${layer.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`layer-panel-${layer.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setActiveIndex(idx)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold transition-all duration-200 ${
                  active
                    ? 'rx-btn-3d border-[#1D4ED8] bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                    : 'border-[#DCE6F8] bg-white/90 text-rx-navy shadow-[0_6px_18px_-10px_rgba(16,24,40,0.14)] hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-rx-blue-light/50'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    active ? 'bg-white/25 text-white' : 'bg-[#EEF5FF] text-rx-blue'
                  }`}
                >
                  {layer.number}
                </span>
                <span>{layer.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Neo-Glass 3D Layer Panel */}
        <div
          ref={panelRef}
          id={`layer-panel-${activeLayer.id}`}
          role="tabpanel"
          aria-labelledby={`layer-tab-${activeLayer.id}`}
          className="mt-6 grid items-stretch gap-6 lg:grid-cols-12"
        >
          <Tilt3DCard
            maxTilt={5.5}
            className="rx-neo-glass-card flex flex-col items-center justify-between rounded-2xl p-6 sm:p-8 lg:col-span-5"
          >
            <div className="relative z-10 flex w-full flex-col items-center [transform-style:preserve-3d]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-rx-blue" aria-hidden="true" />
                <span>{activeLayer.badge}</span>
              </span>

              <div className="rx-sec-step-anim relative my-6 flex h-36 w-36 items-center justify-center [transform:translateZ(26px)] sm:h-40 sm:w-40">
                <div
                  className="pointer-events-none absolute inset-2 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.28),rgba(21,94,239,0.08)_55%,transparent_75%)] blur-xl"
                  aria-hidden="true"
                />
                <div
                  className="rx-orbit-ring pointer-events-none absolute h-36 w-36 rounded-full border border-[#60A5FA]/50"
                  aria-hidden="true"
                >
                  <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-rx-blue shadow-[0_0_8px_rgba(21,94,239,0.9)]" />
                </div>
                <Image
                  src={activeLayer.icon}
                  alt={activeLayer.iconAlt}
                  width={140}
                  height={140}
                  unoptimized
                  className="rx-float-slow relative h-28 w-28 select-none object-contain drop-shadow-[0_18px_28px_rgba(21,94,239,0.3)] sm:h-32 sm:w-32"
                />
              </div>

              <div className="w-full rounded-xl border border-emerald-200/80 bg-emerald-50/75 px-4 py-3 text-center">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.06em] text-rx-success">
                  Threat Mitigated
                </p>
                <p className="mt-1 text-[12.5px] font-semibold text-emerald-950">
                  {activeLayer.threatMitigated}
                </p>
              </div>
            </div>
          </Tilt3DCard>

          <div className="rx-neo-glass-card flex flex-col justify-between rounded-2xl p-6 sm:p-8 lg:col-span-7">
            <div className="rx-sec-step-anim">
              <div className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-rx-blue">
                <span>Layer {activeLayer.number} of 5</span>
              </div>
              <h3 className="mt-2 text-[24px] font-bold tracking-tight text-rx-navy sm:text-[28px]">
                {activeLayer.title}
              </h3>
              <p className="mt-1.5 text-[14px] font-semibold text-rx-body">
                {activeLayer.subtitle}
              </p>
              <p className="mt-4 text-[14.5px] leading-relaxed text-rx-body">
                {activeLayer.description}
              </p>

              <ul className="mt-6 space-y-3">
                {activeLayer.controls.map((control) => (
                  <li
                    key={control}
                    className="flex items-start gap-3 rounded-xl border border-[#E6ECF5] bg-white/80 px-4 py-3 text-[13.5px] font-medium text-rx-navy"
                  >
                    <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-blue" />
                    <span>{control}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6ECF5] pt-5">
              <button
                type="button"
                onClick={() =>
                  setActiveIndex(
                    (prev) => (prev - 1 + DEFENSE_LAYERS.length) % DEFENSE_LAYERS.length,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE6F8] bg-white px-4 py-2 text-[13px] font-semibold text-rx-navy shadow-sm transition hover:border-[#93C5FD] hover:text-rx-blue"
              >
                <span aria-hidden="true">&larr;</span>
                <span>Previous Layer</span>
              </button>

              <span className="text-[12px] font-medium text-rx-muted">
                Use arrow keys or buttons to explore
              </span>

              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % DEFENSE_LAYERS.length)}
                className="rx-btn-3d inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#2563EB] to-rx-blue px-4 py-2 text-[13px] font-semibold text-white"
              >
                <span>Next Layer</span>
                <span aria-hidden="true">&rarr;</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
