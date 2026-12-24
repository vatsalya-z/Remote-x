'use client';

import gsap from 'gsap';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { DownloadIcon } from '../BrandMark';
import {
  CanvasErrorBoundary,
  useIsCompactViewport,
  usePrefersReducedMotion,
  useWebGLSupport,
} from '../features/WebGLGuard';

const Ambient3DOrbitCanvas = dynamic(() => import('../Ambient3DOrbitCanvas'), {
  ssr: false,
});

const HERO_PILLS = ['Ed25519 Signed SDP', 'Explicit Host Approval', 'Zero Media Storage'];

export function HowItWorksHero() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const smoothPointerRef = useRef({ x: 0, y: 0 });
  const scrollProgressRef = useRef(0);

  const webglSupported = useWebGLSupport();
  const reducedMotion = usePrefersReducedMotion();
  const compact = useIsCompactViewport(768);

  useEffect(() => {
    if (reducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.rx-hiw-stagger', {
        y: 20,
        opacity: 0,
        duration: 0.65,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-hiw-center', {
        y: 30,
        scale: 0.93,
        opacity: 0,
        duration: 0.9,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-hiw-chip', {
        scale: 0.65,
        y: 16,
        opacity: 0,
        duration: 0.65,
        stagger: 0.1,
        delay: 0.28,
        ease: 'back.out(1.4)',
        clearProps: 'opacity',
      });
    }, sectionRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  useEffect(() => {
    if (reducedMotion) return;

    let rafId = 0;

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const nx = (event.clientX / window.innerWidth) * 2 - 1;
      const ny = (event.clientY / window.innerHeight) * 2 - 1;
      pointerRef.current.x = Math.max(-1, Math.min(1, nx));
      pointerRef.current.y = Math.max(-1, Math.min(1, ny));
    };

    const handleScroll = () => {
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const progress = Math.max(0, Math.min(1, -rect.top / Math.max(rect.height, 1)));
      scrollProgressRef.current = progress;
    };

    const tick = () => {
      smoothPointerRef.current.x += (pointerRef.current.x - smoothPointerRef.current.x) * 0.08;
      smoothPointerRef.current.y += (pointerRef.current.y - smoothPointerRef.current.y) * 0.08;

      const stage = stageRef.current;
      if (stage) {
        const px = smoothPointerRef.current.x;
        const py = smoothPointerRef.current.y;
        const sp = scrollProgressRef.current;
        stage.style.setProperty('--rx-px', px.toFixed(4));
        stage.style.setProperty('--rx-py', py.toFixed(4));
        stage.style.setProperty('--rx-sp', sp.toFixed(4));
        stage.style.setProperty('--rx-sheen-x', `${(50 + px * 28).toFixed(1)}%`);
        stage.style.setProperty('--rx-sheen-y', `${(45 + py * 24).toFixed(1)}%`);
      }

      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('scroll', handleScroll);
      cancelAnimationFrame(rafId);
    };
  }, [reducedMotion]);

  return (
    <section
      ref={sectionRef}
      className="relative overflow-x-clip bg-gradient-to-b from-[#EEF5FF] via-[#F6F9FF] to-white pb-12 pt-8 sm:pb-14 sm:pt-10 lg:pb-16 lg:pt-12"
    >
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_54%_72%_at_74%_45%,rgba(59,130,246,0.16),rgba(191,219,254,0.12)_45%,transparent_72%)]"
        aria-hidden="true"
      />
      <div
        className="rx-3d-grid-bg pointer-events-none absolute inset-x-0 bottom-0 h-56 opacity-60"
        style={{
          transform: 'perspective(750px) rotateX(64deg) scale(1.3)',
          transformOrigin: 'center bottom',
          maskImage: 'radial-gradient(ellipse 68% 85% at 64% 100%, black 15%, transparent 80%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 68% 85% at 64% 100%, black 15%, transparent 80%)',
        }}
        aria-hidden="true"
      />

      <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:gap-6 lg:px-8">
        {/* Left Copy */}
        <div className="lg:col-span-5">
          <span className="rx-hiw-stagger inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-rx-blue shadow-sm backdrop-blur">
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-rx-blue"
              aria-hidden="true"
            />
            <span>How It Works</span>
          </span>

          <h1 className="rx-hiw-stagger mt-4 text-[36px] font-extrabold leading-[1.08] tracking-[-0.03em] text-rx-navy sm:text-[44px] lg:text-[48px]">
            How RemoteX connects your devices&nbsp;
            <span className="text-rx-blue">securely in seconds.</span>
          </h1>

          <p className="rx-hiw-stagger mt-4 max-w-[445px] text-[15px] leading-[1.6] text-rx-body">
            From hardware-backed Ed25519 device identity to explicit host approval and direct
            peer-to-peer DTLS-SRTP media — see every step behind a RemoteX session.
          </p>

          <div className="rx-hiw-stagger mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/download"
              className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-b from-[#2563EB] to-rx-blue px-5 py-2.5 text-[13.5px] font-semibold text-white sm:w-auto"
            >
              <DownloadIcon className="h-4 w-4 shrink-0" />
              <span>Download RemoteX</span>
            </Link>
            <a
              href="#connection-steps"
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#DCE6F8] bg-white/90 px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-white sm:w-auto"
            >
              <span>See the 4 Steps</span>
              <span aria-hidden="true">&darr;</span>
            </a>
          </div>

          <div className="rx-hiw-stagger mt-6 flex flex-wrap items-center gap-2">
            {HERO_PILLS.map((pill) => (
              <span
                key={pill}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DCE6F8] bg-white/85 px-3 py-1 text-[11px] font-semibold text-rx-navy shadow-sm"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-rx-blue" aria-hidden="true" />
                {pill}
              </span>
            ))}
          </div>
        </div>

        {/* Right — Ultra-Realistic Dual-Laptop + Shield Beam 3D Stage */}
        <div
          ref={stageRef}
          className="rx-perspective-stage relative mx-auto flex h-[240px] w-full max-w-[680px] items-center justify-center sm:h-[360px] lg:col-span-7 lg:h-[420px]"
          style={
            {
              '--rx-px': '0',
              '--rx-py': '0',
              '--rx-sp': '0',
              '--rx-sheen-x': '50%',
              '--rx-sheen-y': '45%',
            } as React.CSSProperties
          }
        >
          {webglSupported && !reducedMotion ? (
            <div className="pointer-events-none absolute inset-0 z-0 opacity-90">
              <CanvasErrorBoundary fallback={null}>
                <Ambient3DOrbitCanvas
                  variant="features"
                  compact={compact}
                  pointerRef={smoothPointerRef}
                  scrollProgressRef={scrollProgressRef}
                />
              </CanvasErrorBoundary>
            </div>
          ) : null}

          <div
            className="pointer-events-none absolute inset-8 rounded-full bg-[radial-gradient(circle_at_var(--rx-sheen-x)_var(--rx-sheen-y),rgba(56,189,248,0.28),rgba(21,94,239,0.1)_48%,transparent_72%)] blur-2xl"
            aria-hidden="true"
          />

          <div
            className="rx-hiw-center rx-preserve-3d relative z-10 w-full max-w-[650px]"
            style={{
              transform:
                'rotateY(calc(var(--rx-px) * 6.5deg)) rotateX(calc(var(--rx-py) * -4.5deg)) translateY(calc(var(--rx-sp) * -26px))',
            }}
          >
            <div className="rx-hero-levitate">
              <Image
                src="/images/how-it-works-hero.webp"
                alt="Two brushed silver laptops connected by a glowing cyan encrypted beam passing through a translucent sapphire security shield"
                width={1344}
                height={756}
                priority
                unoptimized
                sizes="(min-width: 1024px) 650px, 100vw"
                className="h-auto w-full select-none object-contain drop-shadow-[0_26px_42px_rgba(21,94,239,0.22)]"
              />
            </div>
          </div>

          {/* 3 Compact Floating Glass Badges */}
          <div
            className="rx-hiw-chip pointer-events-none absolute left-2 top-6 z-20 hidden sm:block"
            style={{
              transform:
                'translate3d(calc(var(--rx-px) * -16px), calc(var(--rx-py) * -12px + var(--rx-sp) * -24px), 60px)',
            }}
            aria-hidden="true"
          >
            <div className="rx-chip-float-a rounded-full border border-white/85 bg-white/88 px-3 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.28)] backdrop-blur-md">
              1. 9-Digit Device ID
            </div>
          </div>

          <div
            className="rx-hiw-chip pointer-events-none absolute right-2 top-6 z-20 hidden sm:block"
            style={{
              transform:
                'translate3d(calc(var(--rx-px) * 18px), calc(var(--rx-py) * -10px + var(--rx-sp) * -28px), 68px)',
            }}
            aria-hidden="true"
          >
            <div className="rx-chip-float-b rounded-full border border-white/85 bg-white/88 px-3 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.28)] backdrop-blur-md">
              2. Host Consent
            </div>
          </div>

          <div
            className="rx-hiw-chip pointer-events-none absolute bottom-3 left-1/2 z-20 hidden -translate-x-1/2 sm:block"
            style={{
              transform:
                'translateX(-50%) translate3d(calc(var(--rx-px) * 10px), calc(var(--rx-py) * 8px + var(--rx-sp) * -18px), 74px)',
            }}
            aria-hidden="true"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-[#DBEAFE] bg-white/92 px-3.5 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.3)] backdrop-blur-md">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rx-success shadow-[0_0_0_3px_rgba(22,163,74,0.2)]" />
              <span>3. Encrypted DTLS-SRTP P2P</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
