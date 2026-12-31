'use client';

import gsap from 'gsap';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  detectClientDevice,
  detectClientDeviceSync,
  getDownloadCatalog,
  type ClientDeviceInfo,
  type ClientOs,
} from '../lib/downloads';
import { DownloadIcon } from './BrandMark';
import {
  CanvasErrorBoundary,
  useIsCompactViewport,
  usePrefersReducedMotion,
  useWebGLSupport,
} from './features/WebGLGuard';

const Ambient3DOrbitCanvas = dynamic(() => import('./Ambient3DOrbitCanvas'), {
  ssr: false,
});

const TRUST_INDICATORS = [
  {
    title: 'Ultra-Fast',
    detail: 'Low-latency remote access.',
    icon: (
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        className="h-[18px] w-[18px] shrink-0 text-rx-blue"
        aria-hidden="true"
      >
        <path d="M11 2L4.5 11H10l-1 7 6.5-9H10l1-7z" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    title: 'Enterprise-Grade Security',
    detail: 'Identity verification and encrypted connections.',
    icon: (
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        className="h-[18px] w-[18px] shrink-0 text-rx-blue"
        aria-hidden="true"
      >
        <path
          d="M10 2.5l6 2.5v4.5c0 3.7-2.6 6.8-6 8-3.4-1.2-6-4.3-6-8V5l6-2.5z"
          strokeLinejoin="round"
        />
        <path d="M7.5 10l1.8 1.8L12.8 8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    title: 'Cross-Platform',
    detail: 'Windows, macOS and Linux.',
    icon: (
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        className="h-[18px] w-[18px] shrink-0 text-rx-blue"
        aria-hidden="true"
      >
        <path
          d="M3 6.5L10 3l7 3.5L10 10 3 6.5zM3 10.5L10 14l7-3.5M3 14L10 17.5 17 14"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

export function HeroSection() {
  const [clientOs, setClientOs] = useState<ClientOs>('macos');
  const [deviceInfo, setDeviceInfo] = useState<ClientDeviceInfo | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const smoothPointerRef = useRef({ x: 0, y: 0 });
  const scrollProgressRef = useRef(0);

  const webglSupported = useWebGLSupport();
  const reducedMotion = usePrefersReducedMotion();
  const compact = useIsCompactViewport(768);
  const catalog = getDownloadCatalog();

  useEffect(() => {
    let active = true;
    const apply = (info: ClientDeviceInfo) => {
      if (!active) return;
      setDeviceInfo(info);
      if (!info.isMobile && info.os !== 'unknown') {
        setClientOs(info.os);
      }
    };
    apply(detectClientDeviceSync());
    void detectClientDevice().then(apply);
    return () => {
      active = false;
    };
  }, []);

  // GSAP staggered hero entrance
  useEffect(() => {
    if (reducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.rx-home-stagger', {
        y: 18,
        opacity: 0,
        duration: 0.65,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-home-visual', {
        y: 28,
        scale: 0.94,
        opacity: 0,
        duration: 0.9,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-home-hud', {
        scale: 0.72,
        y: 14,
        opacity: 0,
        duration: 0.65,
        stagger: 0.14,
        delay: 0.35,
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
        stage.style.setProperty('--rx-sheen-x', `${(52 + px * 30).toFixed(1)}%`);
        stage.style.setProperty('--rx-sheen-y', `${(46 + py * 24).toFixed(1)}%`);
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

  const primaryPlatform =
    catalog.find((item) => item.os === clientOs) ??
    catalog.find((item) => item.os === 'macos') ??
    catalog[0]!;

  const primaryLabel =
    primaryPlatform.os === 'macos'
      ? 'Download for macOS (Universal)'
      : primaryPlatform.os === 'windows'
        ? 'Download for Windows (.exe)'
        : primaryPlatform.availability === 'preview'
          ? `Download for ${primaryPlatform.name} (Preview)`
          : `Download for ${primaryPlatform.name}`;

  const primaryHref = primaryPlatform.primaryOption.url ?? '/download';
  const isDesktopDetected = Boolean(deviceInfo && !deviceInfo.isMobile && deviceInfo.os !== 'unknown');

  return (
    <section ref={sectionRef} className="relative overflow-x-clip bg-white">
      {/* Subtle luminous icy-blue mist */}
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_75%_at_76%_48%,rgba(219,234,254,0.68),rgba(239,246,255,0.28)_45%,transparent_72%)]"
        aria-hidden="true"
      />

      {/* Subtle 3D architectural perspective grid floor */}
      <div
        className="rx-3d-grid-bg pointer-events-none absolute inset-x-0 bottom-0 h-56 opacity-70"
        style={{
          transform: 'perspective(700px) rotateX(62deg) scale(1.35)',
          transformOrigin: 'center bottom',
          maskImage: 'radial-gradient(ellipse 65% 85% at 62% 100%, black 15%, transparent 80%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 65% 85% at 62% 100%, black 15%, transparent 80%)',
        }}
        aria-hidden="true"
      />

      <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 pb-10 pt-10 sm:px-6 lg:grid-cols-12 lg:gap-4 lg:px-8 lg:pb-14 lg:pt-12">
        {/* Left Column */}
        <div className="lg:col-span-5">
          <div className="rx-home-stagger inline-flex items-center gap-2 rounded-full border border-[#DBEAFE] bg-[#EEF5FF]/90 px-3 py-1 text-[11.5px] font-semibold text-rx-blue shadow-sm backdrop-blur">
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-rx-blue"
              aria-hidden="true"
            />
            <span>Secure · Fast · Cross-Platform</span>
          </div>

          <h1 className="rx-home-stagger mt-4 text-[38px] font-extrabold leading-[1.06] tracking-[-0.03em] text-rx-navy sm:text-[48px] lg:text-[54px]">
            Remote access for <span className="text-rx-blue">individuals, teams,</span> and
            {'\u00A0'}
            <span className="text-rx-blue">businesses.</span>
          </h1>

          <p className="rx-home-stagger mt-4 max-w-[440px] text-[15px] leading-[1.58] text-rx-body">
            Experience a modern remote desktop built for speed, security, and reliability. Connect
            to your devices with a permission-first experience across Windows, macOS, and Linux.
          </p>

          <div className="rx-home-stagger mt-6 flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <a
              href={primaryHref}
              download
              className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-gradient-to-b from-[#2563EB] to-rx-blue px-4 py-2.5 text-[13px] font-semibold text-white hover:from-[#1D4ED8] hover:to-[#1D4ED8] sm:w-auto"
            >
              <DownloadIcon className="h-4 w-4 shrink-0" />
              <span>{primaryLabel}</span>
            </a>

            <Link
              href="#how-it-works"
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-rx-border bg-white/95 px-4 py-2.5 text-[13px] font-semibold text-rx-navy shadow-[0_4px_12px_-6px_rgba(16,24,40,0.12)] transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-rx-blue-light sm:w-auto"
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
              <span>See How It Works</span>
            </Link>
          </div>

          {deviceInfo && (isDesktopDetected || deviceInfo.isMobile) ? (
            <p className="rx-home-stagger mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-rx-muted">
              {deviceInfo.isMobile ? (
                <span>
                  Mobile browser detected &middot; Open on Mac, Windows, or Linux to install.
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium text-rx-navy">
                    <span className="h-1.5 w-1.5 rounded-full bg-rx-success" aria-hidden="true" />
                    Detected {deviceInfo.deviceLabel}
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <span>
                    {deviceInfo.os === 'macos'
                      ? 'Apple Silicon & Intel, macOS 10.15+'
                      : deviceInfo.os === 'windows'
                        ? 'Native Windows 10/11 installer'
                        : 'Ubuntu, Debian & Fedora preview'}
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <Link href="/download" className="font-semibold text-rx-blue hover:underline">
                    Other platforms &rarr;
                  </Link>
                </>
              )}
            </p>
          ) : null}

          <div className="rx-home-stagger mt-7 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            {TRUST_INDICATORS.map((item) => (
              <div key={item.title} className="flex min-w-0 items-start gap-2">
                <span className="mt-0.5 shrink-0">{item.icon}</span>
                <div className="min-w-0">
                  <p className="text-[12px] font-bold leading-tight text-rx-navy">{item.title}</p>
                  <p className="mt-0.5 text-[10.5px] leading-tight text-rx-muted">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Column — Multi-Plane 3D Dual-Laptop Showcase + Real WebGL Orbital Light & Bokeh FX */}
        <div
          ref={stageRef}
          className="rx-perspective-stage relative lg:col-span-7 lg:-mr-6"
          style={
            {
              '--rx-px': '0',
              '--rx-py': '0',
              '--rx-sp': '0',
              '--rx-sheen-x': '52%',
              '--rx-sheen-y': '46%',
            } as React.CSSProperties
          }
        >
          {/* Real Three.js / R3F WebGL ambient glowing orbital arcs & volumetric bokeh */}
          {webglSupported && !reducedMotion ? (
            <div className="pointer-events-none absolute -inset-4 z-0 opacity-90">
              <CanvasErrorBoundary fallback={null}>
                <Ambient3DOrbitCanvas
                  variant="home"
                  compact={compact}
                  pointerRef={smoothPointerRef}
                  scrollProgressRef={scrollProgressRef}
                />
              </CanvasErrorBoundary>
            </div>
          ) : null}

          {/* Reactive studio glow aura behind laptops */}
          <div
            className="pointer-events-none absolute inset-6 rounded-full bg-[radial-gradient(circle_at_var(--rx-sheen-x)_var(--rx-sheen-y),rgba(56,189,248,0.26),rgba(21,94,239,0.1)_48%,transparent_72%)] blur-2xl"
            aria-hidden="true"
          />

          <div
            className="rx-preserve-3d relative z-10 mx-auto w-full max-w-[680px]"
            style={{
              transform:
                'rotateY(calc(var(--rx-px) * 6.5deg)) rotateX(calc(var(--rx-py) * -4.5deg)) translateY(calc(var(--rx-sp) * -26px))',
            }}
          >
            <div className="rx-home-visual rx-hero-levitate">
              <Image
                src="/images/hero-devices.webp"
                alt="MacBook viewer displaying a live RemoteX DTLS-SRTP connected session linked to a Windows 11 host laptop with a dotted world map and security shield"
                width={1248}
                height={832}
                priority
                unoptimized
                sizes="(min-width: 1024px) 680px, 100vw"
                className="h-auto w-full select-none object-contain drop-shadow-[0_28px_46px_rgba(21,94,239,0.2)]"
              />
            </div>

            {/* Floating Z-depth 3D glass HUD chip — top right */}
            <div
              className="rx-home-hud pointer-events-none absolute right-2 top-6 hidden sm:block"
              style={{
                transform:
                  'translate3d(calc(var(--rx-px) * 18px), calc(var(--rx-py) * -14px + var(--rx-sp) * -22px), 54px)',
              }}
              aria-hidden="true"
            >
              <div className="rx-chip-float-a flex items-center gap-2 rounded-xl border border-white/85 bg-white/85 px-3 py-2 text-[11px] font-semibold text-rx-navy shadow-[0_16px_34px_-10px_rgba(16,24,40,0.22)] backdrop-blur-md">
                <span className="h-2 w-2 animate-pulse rounded-full bg-rx-success shadow-[0_0_0_3px_rgba(22,163,74,0.2)]" />
                <span>DTLS-SRTP · Direct P2P</span>
              </div>
            </div>

            {/* Floating Z-depth 3D glass HUD chip — bottom right */}
            <div
              className="rx-home-hud pointer-events-none absolute bottom-3 right-6 hidden sm:block"
              style={{
                transform:
                  'translate3d(calc(var(--rx-px) * 14px), calc(var(--rx-py) * 12px + var(--rx-sp) * -16px), 62px)',
              }}
              aria-hidden="true"
            >
              <div className="rx-chip-float-b flex items-center gap-2 rounded-xl border border-[#DBEAFE] bg-white/92 px-3 py-2 text-[11px] font-semibold text-rx-navy shadow-[0_16px_34px_-10px_rgba(21,94,239,0.28)] backdrop-blur-md">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-rx-blue text-white">
                  <svg
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                    className="h-3.5 w-3.5"
                  >
                    <path
                      d="M8 2l5 2v3.6c0 2.9-2.1 5.4-5 6.4-2.9-1-5-3.5-5-6.4V4l5-2z"
                      strokeLinejoin="round"
                    />
                    <path d="M6 8l1.4 1.4L10.3 6.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <span>Ed25519 Verified · Host Approved</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
