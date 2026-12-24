'use client';

import gsap from 'gsap';
import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { CheckCircleIcon } from '../BrandMark';
import { usePrefersReducedMotion } from '../features/WebGLGuard';
import { Tilt3DCard } from '../Tilt3DCard';
import { LIFECYCLE_STEPS, type LifecycleNodeId } from './howItWorksData';

function NodePill({
  label,
  sublabel,
  active,
}: {
  label: string;
  sublabel: string;
  active: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center rounded-xl border px-3 py-2.5 text-center transition-all duration-300 ${
        active
          ? 'border-[#60A5FA] bg-gradient-to-b from-white to-[#EFF6FF] shadow-[0_10px_24px_-10px_rgba(21,94,239,0.42)]'
          : 'border-[#E2E8F0] bg-white/65 opacity-60'
      }`}
    >
      <span
        className={`h-2 w-2 rounded-full transition-colors ${
          active ? 'bg-rx-success shadow-[0_0_0_3px_rgba(22,163,74,0.2)]' : 'bg-slate-300'
        }`}
        aria-hidden="true"
      />
      <span className="mt-1.5 text-[11px] font-bold leading-tight text-rx-navy">{label}</span>
      <span className="mt-0.5 text-[9.5px] leading-tight text-rx-muted">{sublabel}</span>
    </div>
  );
}

export function ConnectionLifecycleInteractive() {
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  const activeStep = LIFECYCLE_STEPS[activeIndex]!;

  useEffect(() => {
    if (reducedMotion || !panelRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.rx-step-animate',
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
    const count = LIFECYCLE_STEPS.length;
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

  const isNodeActive = (id: LifecycleNodeId) => activeStep.activeNodes.includes(id);

  return (
    <section
      id="connection-steps"
      aria-labelledby="connection-steps-heading"
      className="bg-white py-12 sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-flex rounded-full border border-[#DBEAFE] bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
            4-Step Session Flow
          </span>
          <h2
            id="connection-steps-heading"
            className="mt-3 text-balance text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
          >
            Four transparent steps from request to live screen.
          </h2>
          <p className="mt-2 text-[14.5px] leading-relaxed text-rx-body">
            Select any step to inspect how identity verification, signaling, consent, and encrypted
            peer-to-peer media fit together.
          </p>
        </div>

        {/* Keyboard-accessible horizontal stepper (left-aligned below lg to avoid left clipping) */}
        <div
          role="tablist"
          aria-label="RemoteX connection steps"
          className="rx-no-scrollbar mt-8 flex items-center justify-start gap-2.5 overflow-x-auto py-2 lg:justify-center"
        >
          {LIFECYCLE_STEPS.map((step, idx) => {
            const active = idx === activeIndex;
            return (
              <button
                key={step.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`step-tab-${step.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`step-panel-${step.id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => setActiveIndex(idx)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                className={`inline-flex shrink-0 items-center gap-2.5 rounded-full border px-4 py-2 text-[13px] font-semibold transition-all duration-200 ${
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
                  {step.number}
                </span>
                <span>{step.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Interactive Neo-Glass 3D Stage */}
        <div
          ref={panelRef}
          id={`step-panel-${activeStep.id}`}
          role="tabpanel"
          aria-labelledby={`step-tab-${activeStep.id}`}
          className="mt-6 grid items-stretch gap-6 lg:grid-cols-12"
        >
          {/* Left Visual & Live 3-Node Flow */}
          <Tilt3DCard
            maxTilt={5}
            className="rx-neo-glass-card flex flex-col items-center justify-between rounded-2xl p-6 sm:p-8 lg:col-span-5"
          >
            <div className="relative z-10 flex w-full flex-col items-center [transform-style:preserve-3d]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-rx-blue" aria-hidden="true" />
                <span>{activeStep.protocolBadge}</span>
              </span>

              {/* Floating 3D transparent WebP icon with orbiting halo */}
              <div className="rx-step-animate relative my-6 flex h-36 w-36 items-center justify-center [transform:translateZ(26px)] sm:h-40 sm:w-40">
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
                  src={activeStep.icon}
                  alt={activeStep.iconAlt}
                  width={140}
                  height={140}
                  unoptimized
                  className="rx-float-slow relative h-28 w-28 select-none object-contain drop-shadow-[0_18px_28px_rgba(21,94,239,0.3)] sm:h-32 sm:w-32"
                />
              </div>

              {/* Live 3-Node Architecture Flow */}
              <div className="w-full rounded-xl border border-[#DCE6F8] bg-white/80 p-3.5 shadow-inner">
                <div className="grid grid-cols-3 items-center gap-2">
                  <NodePill label="Viewer" sublabel="Client App" active={isNodeActive('viewer')} />
                  <NodePill
                    label="Control Plane"
                    sublabel="WSS / Redis"
                    active={isNodeActive('signaling')}
                  />
                  <NodePill label="Host" sublabel="Remote PC" active={isNodeActive('host')} />
                </div>

                {/* Animated connector bar */}
                <div className="mt-3 flex items-center justify-center">
                  {activeStep.directBeamActive ? (
                    <div className="flex w-full items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-rx-blue" />
                      <svg
                        viewBox="0 0 240 12"
                        fill="none"
                        className="h-3 flex-1"
                        aria-hidden="true"
                      >
                        <path d="M2 6h236" stroke="#BFDBFE" strokeWidth="2" strokeLinecap="round" />
                        <path
                          d="M2 6h236"
                          stroke="#155EEF"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeDasharray="8 10"
                          className="rx-beam-flow"
                        />
                      </svg>
                      <span className="h-2 w-2 shrink-0 rounded-full bg-rx-success" />
                    </div>
                  ) : (
                    <div className="grid w-full grid-cols-2 gap-2">
                      <svg
                        viewBox="0 0 110 10"
                        fill="none"
                        className="h-2.5 w-full"
                        aria-hidden="true"
                      >
                        <path
                          d="M2 5h106"
                          stroke={activeStep.beamLeftActive ? '#155EEF' : '#CBD5E1'}
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeDasharray={activeStep.beamLeftActive ? '6 8' : '2 6'}
                          className={activeStep.beamLeftActive ? 'rx-beam-flow' : undefined}
                        />
                      </svg>
                      <svg
                        viewBox="0 0 110 10"
                        fill="none"
                        className="h-2.5 w-full"
                        aria-hidden="true"
                      >
                        <path
                          d="M2 5h106"
                          stroke={activeStep.beamRightActive ? '#155EEF' : '#CBD5E1'}
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeDasharray={activeStep.beamRightActive ? '6 8' : '2 6'}
                          className={activeStep.beamRightActive ? 'rx-beam-flow' : undefined}
                        />
                      </svg>
                    </div>
                  )}
                </div>
                <p className="mt-2 text-center text-[10.5px] font-medium text-rx-muted">
                  {activeStep.directBeamActive
                    ? 'Direct P2P DTLS-SRTP media stream (control plane bypassed)'
                    : activeStep.beamLeftActive && activeStep.beamRightActive
                      ? 'Signed signaling metadata routed via TLS / WSS'
                      : activeStep.beamRightActive
                        ? 'Host reviews request and enforces OS permissions'
                        : 'Local Ed25519 keys stay inside OS credential vaults'}
                </p>
              </div>
            </div>
          </Tilt3DCard>

          {/* Right Detailed Breakdown */}
          <div className="rx-neo-glass-card flex flex-col justify-between rounded-2xl p-6 sm:p-8 lg:col-span-7">
            <div className="rx-step-animate">
              <div className="inline-flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-rx-blue">
                <span>Step {activeStep.number} of 4</span>
              </div>
              <h3 className="mt-2 text-[24px] font-bold tracking-tight text-rx-navy sm:text-[28px]">
                {activeStep.title}
              </h3>
              <p className="mt-1.5 text-[14px] font-semibold text-rx-body">{activeStep.subtitle}</p>
              <p className="mt-4 text-[14.5px] leading-relaxed text-rx-body">
                {activeStep.description}
              </p>

              <ul className="mt-6 space-y-3">
                {activeStep.points.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-3 rounded-xl border border-[#E6ECF5] bg-white/80 px-4 py-3 text-[13.5px] font-medium text-rx-navy"
                  >
                    <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-blue" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[#E6ECF5] pt-5">
              <button
                type="button"
                onClick={() =>
                  setActiveIndex(
                    (prev) => (prev - 1 + LIFECYCLE_STEPS.length) % LIFECYCLE_STEPS.length,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE6F8] bg-white px-4 py-2 text-[13px] font-semibold text-rx-navy shadow-sm transition hover:border-[#93C5FD] hover:text-rx-blue"
              >
                <span aria-hidden="true">&larr;</span>
                <span>Previous Step</span>
              </button>

              <span className="text-[12px] font-medium text-rx-muted">
                Use arrow keys or buttons to explore
              </span>

              <button
                type="button"
                onClick={() => setActiveIndex((prev) => (prev + 1) % LIFECYCLE_STEPS.length)}
                className="rx-btn-3d inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#2563EB] to-rx-blue px-4 py-2 text-[13px] font-semibold text-white"
              >
                <span>Next Step</span>
                <span aria-hidden="true">&rarr;</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
