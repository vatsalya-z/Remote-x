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
} from './WebGLGuard';

const Ambient3DOrbitCanvas = dynamic(() => import('../Ambient3DOrbitCanvas'), {
  ssr: false,
});

interface FloatingTileConfig {
  id: string;
  src: string;
  alt: string;
  label: string;
  className: string;
  z: number;
  parallaxX: number;
  parallaxY: number;
  floatClass: string;
}

const FLOATING_TILES: FloatingTileConfig[] = [
  {
    id: 'shield',
    src: '/images/icon-3d-shield.webp',
    alt: '3D crystal security shield with padlock',
    label: 'Verified Security',
    className: 'left-1 top-3 sm:left-3 sm:top-6 lg:left-2 lg:top-8',
    z: 86,
    parallaxX: -20,
    parallaxY: -14,
    floatClass: 'rx-chip-float-a',
  },
  {
    id: 'monitor',
    src: '/images/icon-3d-monitor.webp',
    alt: '3D remote display monitor with cursor',
    label: 'Live Display',
    className: 'left-0 bottom-12 sm:left-4 sm:bottom-14 lg:left-3 lg:bottom-16',
    z: 68,
    parallaxX: -14,
    parallaxY: 16,
    floatClass: 'rx-chip-float-b',
  },
  {
    id: 'folder',
    src: '/images/icon-3d-folder.webp',
    alt: '3D frosted crystal file transfer folder',
    label: 'File Transfer',
    className: 'right-1 top-4 sm:right-4 sm:top-8 lg:right-3 lg:top-9',
    z: 82,
    parallaxX: 22,
    parallaxY: -16,
    floatClass: 'rx-chip-float-b',
  },
  {
    id: 'chip',
    src: '/images/icon-3d-chip.webp',
    alt: '3D performance microchip with lightning bolt',
    label: 'HW Accelerated',
    className: 'right-0 bottom-12 sm:right-4 sm:bottom-16 lg:right-3 lg:bottom-16',
    z: 74,
    parallaxX: 16,
    parallaxY: 14,
    floatClass: 'rx-chip-float-a',
  },
];

export function FeaturesHero() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const copyRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const smoothPointerRef = useRef({ x: 0, y: 0 });
  const scrollProgressRef = useRef(0);

  const webglSupported = useWebGLSupport();
  const reducedMotion = usePrefersReducedMotion();
  const compact = useIsCompactViewport(768);

  // Choreographed GSAP entrance for copy, centerpiece, and floating 3D tiles
  useEffect(() => {
    if (reducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.rx-fhero-stagger', {
        y: 20,
        opacity: 0,
        duration: 0.68,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-fhero-center', {
        y: 34,
        scale: 0.92,
        opacity: 0,
        duration: 0.95,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-fhero-tile', {
        scale: 0.5,
        y: 22,
        opacity: 0,
        duration: 0.72,
        stagger: 0.1,
        delay: 0.25,
        ease: 'back.out(1.4)',
        clearProps: 'opacity',
      });
    }, sectionRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  // Spring-smoothed multi-plane pointer & scroll parallax (zero React re-renders)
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
        stage.style.setProperty('--rx-sheen-x', `${(50 + px * 32).toFixed(1)}%`);
        stage.style.setProperty('--rx-sheen-y', `${(44 + py * 26).toFixed(1)}%`);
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
      {/* Ambient layered studio spotlight */}
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_52%_72%_at_74%_44%,rgba(59,130,246,0.18),rgba(191,219,254,0.12)_44%,transparent_72%)]"
        aria-hidden="true"
      />
      {/* Subtle perspective floor grid */}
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
        {/* Left copy column */}
        <div ref={copyRef} className="lg:col-span-5">
          <span className="rx-fhero-stagger inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-rx-blue shadow-sm backdrop-blur">
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-rx-blue"
              aria-hidden="true"
            />
            <span>Features</span>
          </span>

          <h1 className="rx-fhero-stagger mt-4 text-[38px] font-extrabold leading-[1.06] tracking-[-0.03em] text-rx-navy sm:text-[46px] lg:text-[52px]">
            Powerful features for{' '}
            <span className="text-rx-blue">secure, fast, and reliable&nbsp;</span>remote access.
          </h1>

          <p className="rx-fhero-stagger mt-4 max-w-[440px] text-[15.5px] leading-[1.6] text-rx-body">
            Everything you need for remote access, remote support, and IT assistance, built with a
            privacy-first approach.
          </p>

          <div className="rx-fhero-stagger mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/download"
              className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-b from-[#2563EB] to-rx-blue px-6 py-3 text-[13.5px] font-semibold text-white sm:w-auto"
            >
              <DownloadIcon className="h-4 w-4" />
              <span>Download RemoteX</span>
            </Link>
            <Link
              href="/pricing"
              className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#DCE6F8] bg-white/90 px-6 py-3 text-[13.5px] font-semibold text-rx-navy shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-white sm:w-auto"
            >
              <svg
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                className="h-4 w-4 text-rx-navy"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="7.5" />
                <path d="M8.5 7.2l4.3 2.8-4.3 2.8V7.2z" fill="currentColor" stroke="none" />
              </svg>
              <span>View Pricing</span>
            </Link>
          </div>
        </div>

        {/* Right column — Ultra-Realistic Studio 3D Stage + Real WebGL Orbital Light & Bokeh FX */}
        <div
          ref={stageRef}
          className="rx-perspective-stage relative mx-auto flex h-[270px] w-full max-w-[680px] items-center justify-center sm:h-[400px] lg:col-span-7 lg:h-[465px]"
          style={
            {
              '--rx-px': '0',
              '--rx-py': '0',
              '--rx-sp': '0',
              '--rx-sheen-x': '50%',
              '--rx-sheen-y': '44%',
            } as React.CSSProperties
          }
        >
          {/* Real Three.js / R3F WebGL glowing orbital arcs & soft volumetric bokeh particles */}
          {webglSupported && !reducedMotion ? (
            <div className="pointer-events-none absolute inset-0 z-0 opacity-95">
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

          {/* Dynamic radial sapphire glow behind the laptop */}
          <div
            className="pointer-events-none absolute inset-8 rounded-full bg-[radial-gradient(circle_at_var(--rx-sheen-x)_var(--rx-sheen-y),rgba(56,189,248,0.28),rgba(21,94,239,0.1)_46%,transparent_72%)] blur-2xl"
            aria-hidden="true"
          />

          {/* Main 3D tilted plane containing the ultra-realistic studio laptop CGI render */}
          <div
            className="rx-fhero-center rx-preserve-3d relative z-10 w-[96%] max-w-[640px]"
            style={{
              transform:
                'rotateY(calc(var(--rx-px) * 7deg)) rotateX(calc(var(--rx-py) * -5deg)) translateY(calc(var(--rx-sp) * -28px))',
            }}
          >
            <div className="rx-hero-levitate">
              <Image
                src="/images/features-hero-laptop.webp"
                alt="Ultra-realistic metallic silver laptop running RemoteX on a glowing blue holographic pedestal with a translucent world globe"
                width={1344}
                height={756}
                priority
                unoptimized
                sizes="(min-width: 1024px) 640px, 96vw"
                className="h-auto w-full select-none object-contain drop-shadow-[0_28px_46px_rgba(21,94,239,0.22)]"
              />
            </div>
          </div>

          {/* 4 Independent Floating Ultra-Realistic Neo-Glass 3D CGI Tiles */}
          {FLOATING_TILES.map((tile) => (
            <div
              key={tile.id}
              className={`rx-fhero-tile pointer-events-none absolute z-20 hidden sm:block ${tile.className}`}
              style={{
                transform: `translate3d(calc(var(--rx-px) * ${tile.parallaxX}px), calc(var(--rx-py) * ${tile.parallaxY}px + var(--rx-sp) * -${Math.round(tile.z * 0.45)}px), ${tile.z}px)`,
              }}
              aria-hidden="true"
            >
              <div className={tile.floatClass}>
                <div className="group flex flex-col items-center rounded-2xl border border-white/85 bg-white/75 p-2 shadow-[0_18px_36px_-10px_rgba(21,94,239,0.28),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-md">
                  <Image
                    src={tile.src}
                    alt={tile.alt}
                    width={62}
                    height={62}
                    unoptimized
                    className="h-[52px] w-[52px] select-none object-contain drop-shadow-[0_8px_14px_rgba(21,94,239,0.26)] lg:h-[60px] lg:w-[60px]"
                  />
                  <span className="mt-0.5 whitespace-nowrap text-[9.5px] font-semibold tracking-tight text-rx-navy">
                    {tile.label}
                  </span>
                </div>
              </div>
            </div>
          ))}

          {/* Floating telemetry status chip */}
          <div
            className="rx-fhero-tile pointer-events-none absolute bottom-1 left-1/2 z-20 hidden -translate-x-1/2 sm:block"
            style={{
              transform:
                'translateX(-50%) translate3d(calc(var(--rx-px) * 10px), calc(var(--rx-py) * 8px + var(--rx-sp) * -20px), 84px)',
            }}
            aria-hidden="true"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-[#DBEAFE] bg-white/90 px-3.5 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_30px_-10px_rgba(21,94,239,0.3)] backdrop-blur-md">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rx-success shadow-[0_0_0_3px_rgba(22,163,74,0.2)]" />
              <span>Encrypted · Low-Latency · Native App</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
