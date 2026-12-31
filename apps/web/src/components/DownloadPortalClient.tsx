'use client';

import gsap from 'gsap';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import {
  APP_VERSION,
  detectClientDevice,
  detectClientDeviceSync,
  getDownloadCatalog,
  getReleasesPageUrl,
  type ClientDeviceInfo,
  type ClientOs,
  type PlatformDownload,
} from '../lib/downloads';
import { AppleIcon, DownloadIcon, LinuxIcon } from './BrandMark';
import { INSTALL_GUIDES, type InstallOs } from './download/downloadSetupData';
import {
  CanvasErrorBoundary,
  useIsCompactViewport,
  usePrefersReducedMotion,
  useWebGLSupport,
} from './features/WebGLGuard';
import { Reveal3D } from './Reveal3D';
import { Tilt3DCard } from './Tilt3DCard';

const Ambient3DOrbitCanvas = dynamic(() => import('./Ambient3DOrbitCanvas'), {
  ssr: false,
});

function WindowsBlueIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="#00A4EF" className={className} aria-hidden="true">
      <path d="M3 5.5L10.4 4.5v7.1H3V5.5zm8.4-1.1L21 3v8.6h-9.6V4.4zM3 12.6h7.4v7.1L3 18.7v-6.1zm8.4 0H21V21l-9.6-1.4v-7z" />
    </svg>
  );
}

function PlatformIcon({ os }: { os: PlatformDownload['os'] }) {
  if (os === 'macos') return <AppleIcon className="h-7 w-7 text-rx-navy" />;
  if (os === 'windows') return <WindowsBlueIcon className="h-7 w-7" />;
  return <LinuxIcon className="h-7 w-7 text-rx-navy" />;
}

const BADGE_CLASS: Record<PlatformDownload['badgeTone'], string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-rx-success',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  info: 'border-[#BFDBFE] bg-[#EFF6FF] text-rx-blue',
};

const GUIDE_ORDER: InstallOs[] = ['macos', 'windows', 'linux'];

export function DownloadPortalClient() {
  const [clientOs, setClientOs] = useState<ClientOs>('macos');
  const [deviceInfo, setDeviceInfo] = useState<ClientDeviceInfo | null>(null);
  const [guideOs, setGuideOs] = useState<InstallOs>('macos');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const heroRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const guideTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pointerRef = useRef({ x: 0, y: 0 });
  const smoothPointerRef = useRef({ x: 0, y: 0 });
  const scrollProgressRef = useRef(0);

  const webglSupported = useWebGLSupport();
  const reducedMotion = usePrefersReducedMotion();
  const compact = useIsCompactViewport(768);

  const catalog = getDownloadCatalog();
  const releasesUrl = getReleasesPageUrl();
  const anyPublished = catalog.some((p) => p.primaryOption.url !== null);

  useEffect(() => {
    let active = true;
    const apply = (info: ClientDeviceInfo) => {
      if (!active) return;
      setDeviceInfo(info);
      if (!info.isMobile && info.os !== 'unknown') {
        setClientOs(info.os);
        setGuideOs(info.os);
      }
    };
    apply(detectClientDeviceSync());
    void detectClientDevice().then(apply);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (reducedMotion || !heroRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.rx-dl-stagger', {
        y: 18,
        opacity: 0,
        duration: 0.62,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-dl-visual', {
        y: 28,
        scale: 0.94,
        opacity: 0,
        duration: 0.88,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    }, heroRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  useEffect(() => {
    if (reducedMotion) return;
    let rafId = 0;

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerRef.current.x = Math.max(-1, Math.min(1, (event.clientX / window.innerWidth) * 2 - 1));
      pointerRef.current.y = Math.max(
        -1,
        Math.min(1, (event.clientY / window.innerHeight) * 2 - 1),
      );
    };

    const handleScroll = () => {
      const el = heroRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      scrollProgressRef.current = Math.max(0, Math.min(1, -rect.top / Math.max(rect.height, 1)));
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
      }
      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    rafId = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('scroll', handleScroll);
      cancelAnimationFrame(rafId);
    };
  }, [reducedMotion]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      // Clipboard API may be blocked in restricted contexts.
    }
  };

  const handleGuideKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const count = GUIDE_ORDER.length;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      const next = (index + 1) % count;
      setGuideOs(GUIDE_ORDER[next]!);
      guideTabRefs.current[next]?.focus();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = (index - 1 + count) % count;
      setGuideOs(GUIDE_ORDER[prev]!);
      guideTabRefs.current[prev]?.focus();
    }
  };

  const recommended =
    catalog.find((p) => p.os === clientOs) ?? catalog.find((p) => p.os === 'macos') ?? catalog[0]!;
  const isDesktopDetected = Boolean(deviceInfo && !deviceInfo.isMobile && deviceInfo.os !== 'unknown');
  const orderedCatalog = isDesktopDetected
    ? [...catalog].sort((a, b) => (a.os === clientOs ? -1 : b.os === clientOs ? 1 : 0))
    : catalog;
  const activeGuide = INSTALL_GUIDES[guideOs];
  const recommendedSecondary = recommended.secondaryOptions[0];

  return (
    <div>
      {/* Section 1: Neo-Glass 3D Auto-Detected Hero */}
      <section
        ref={heroRef}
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
          <div className="lg:col-span-6">
            <span className="rx-dl-stagger inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-rx-blue shadow-sm backdrop-blur">
              <span
                className="h-1.5 w-1.5 animate-pulse rounded-full bg-rx-success"
                aria-hidden="true"
              />
              <span>
                Release v{APP_VERSION} &middot;{' '}
                {deviceInfo?.isMobile
                  ? 'Mobile Browser Detected'
                  : isDesktopDetected && deviceInfo
                    ? `Detected: ${deviceInfo.deviceLabel}`
                    : 'Cross-Platform'}
              </span>
            </span>

            <h1 className="rx-dl-stagger mt-4 text-[38px] font-extrabold leading-[1.06] tracking-[-0.03em] text-rx-navy sm:text-[46px] lg:text-[52px]">
              Download RemoteX for&nbsp;
              <span className="text-rx-blue">{recommended.name}.</span>
            </h1>

            <p className="rx-dl-stagger mt-4 max-w-[490px] text-[15.5px] leading-[1.6] text-rx-body">
              {recommended.subtitle} &mdash; {recommended.primaryOption.format} (
              {recommended.primaryOption.sizeLabel}). Built natively in Rust and Tauri 2 with
              verified SHA-256 checksums.
            </p>

            {deviceInfo && (isDesktopDetected || deviceInfo.isMobile) ? (
              <div
                className={`rx-dl-stagger mt-4 flex max-w-[500px] items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-snug ${
                  deviceInfo.isMobile
                    ? 'border-amber-200 bg-amber-50/90 text-amber-900'
                    : 'border-emerald-200/90 bg-emerald-50/80 text-emerald-950'
                }`}
              >
                <span
                  className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${
                    deviceInfo.isMobile ? 'bg-amber-600' : 'bg-rx-success'
                  }`}
                  aria-hidden="true"
                >
                  {deviceInfo.isMobile ? 'i' : '✓'}
                </span>
                <span>
                  <strong className="font-semibold">{deviceInfo.recommendationTitle}:</strong>{' '}
                  {deviceInfo.recommendationReason}
                </span>
              </div>
            ) : null}

            <div className="rx-dl-stagger mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
              {recommended.primaryOption.url ? (
                <a
                  href={recommended.primaryOption.url}
                  download
                  className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-b from-[#2563EB] to-rx-blue px-5 py-2.5 text-[13.5px] font-semibold text-white sm:w-auto"
                >
                  <DownloadIcon className="h-4 w-4 shrink-0" />
                  <span>{recommended.primaryOption.label}</span>
                </a>
              ) : (
                <a
                  href={releasesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-b from-[#2563EB] to-rx-blue px-5 py-2.5 text-[13.5px] font-semibold text-white sm:w-auto"
                >
                  <span>Open GitHub Releases</span>
                </a>
              )}

              <a
                href="#checksums"
                className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#DCE6F8] bg-white/90 px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-white sm:w-auto"
              >
                <span>Verify SHA-256</span>
                <span aria-hidden="true">&darr;</span>
              </a>
            </div>

            <div className="rx-dl-stagger mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12px] text-rx-muted">
              <span className="font-mono text-rx-body">{recommended.primaryOption.fileName}</span>
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                <span aria-hidden="true">&middot;</span>
                <span>{recommended.architecture}</span>
              </span>
              {recommendedSecondary?.url ? (
                <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                  <span aria-hidden="true">&middot;</span>
                  <a
                    href={recommendedSecondary.url}
                    download
                    className="font-semibold text-rx-blue hover:underline"
                  >
                    or {recommendedSecondary.shortLabel}
                  </a>
                </span>
              ) : null}
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
                <span aria-hidden="true">&middot;</span>
                <a
                  href={releasesUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-rx-blue hover:underline"
                >
                  GitHub Releases &#8599;
                </a>
              </span>
            </div>
          </div>

          <div
            ref={stageRef}
            className="rx-perspective-stage relative mx-auto flex h-[260px] w-full max-w-[600px] items-center justify-center sm:h-[360px] lg:col-span-6 lg:h-[400px]"
            style={
              {
                '--rx-px': '0',
                '--rx-py': '0',
                '--rx-sp': '0',
              } as React.CSSProperties
            }
          >
            {webglSupported && !reducedMotion ? (
              <div className="pointer-events-none absolute -inset-4 z-0 opacity-85">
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

            <div
              className="rx-dl-visual rx-preserve-3d relative z-10 w-full max-w-[560px]"
              style={{
                transform:
                  'rotateY(calc(var(--rx-px) * 6deg)) rotateX(calc(var(--rx-py) * -4deg)) translateY(calc(var(--rx-sp) * -22px))',
              }}
            >
              <div className="rx-hero-levitate">
                <Image
                  src="/images/features-hero-laptop.webp"
                  alt="Ultra-realistic metallic silver laptop running RemoteX v0.1.0 on a glowing blue pedestal"
                  width={1344}
                  height={756}
                  priority
                  unoptimized
                  sizes="(min-width: 1024px) 560px, 96vw"
                  className="h-auto w-full select-none object-contain drop-shadow-[0_26px_42px_rgba(21,94,239,0.22)]"
                />
              </div>
            </div>

            <div
              className="pointer-events-none absolute right-2 top-5 z-20 hidden sm:block"
              style={{
                transform:
                  'translate3d(calc(var(--rx-px) * 14px), calc(var(--rx-py) * -10px), 56px)',
              }}
              aria-hidden="true"
            >
              <div className="rx-chip-float-a rounded-full border border-white/85 bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.28)] backdrop-blur-md">
                v{APP_VERSION} Verified Release
              </div>
            </div>

            <div
              className="pointer-events-none absolute bottom-3 left-1/2 z-20 hidden -translate-x-1/2 sm:block"
              style={{
                transform:
                  'translateX(-50%) translate3d(calc(var(--rx-px) * 10px), calc(var(--rx-py) * 8px), 62px)',
              }}
              aria-hidden="true"
            >
              <div className="inline-flex items-center gap-2 rounded-full border border-[#DBEAFE] bg-white/92 px-3.5 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.3)] backdrop-blur-md">
                <span className="h-2 w-2 rounded-full bg-rx-success" />
                <span>SHA-256 Checksums Included</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {!anyPublished ? (
        <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 lg:px-8">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
            <strong>Pre-release notice:</strong> Direct download URLs are not configured in this
            environment yet (so no broken 404 buttons are shown). Set{' '}
            <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
              NEXT_PUBLIC_RELEASE_BASE_URL
            </code>{' '}
            after running the cross-platform release workflow.
          </div>
        </div>
      ) : null}

      {/* Section 2: All Supported Platforms */}
      <section
        id="all-platforms"
        aria-labelledby="platforms-grid-heading"
        className="bg-white py-12 sm:py-16"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <Reveal3D>
            <div className="mx-auto max-w-2xl text-center">
              <span className="inline-flex rounded-full border border-[#DBEAFE] bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
                All Platforms
              </span>
              <h2
                id="platforms-grid-heading"
                className="mt-3 text-balance text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
              >
                Native installers for every desktop.
              </h2>
              <p className="mt-2 text-balance text-[14.5px] leading-relaxed text-rx-body">
                Built natively per operating system with real capture, hardware encoding, and OS
                keystore integration.
              </p>
            </div>
          </Reveal3D>

          <div className="mt-9 grid items-stretch gap-6 md:grid-cols-3">
            {orderedCatalog.map((platform, idx) => {
              const isDetected = isDesktopDetected && clientOs === platform.os;
              return (
                <Reveal3D key={platform.os} delayMs={idx * 90} className="h-full">
                  <Tilt3DCard
                    as="article"
                    maxTilt={4.5}
                    className={`flex h-full flex-col rounded-2xl p-6 sm:p-7 ${
                      isDetected
                        ? 'border border-[#60A5FA] bg-gradient-to-b from-white via-[#F5F9FF] to-[#EDF4FF] shadow-[0_22px_50px_-22px_rgba(21,94,239,0.38)] ring-1 ring-[#93C5FD]/60'
                        : 'rx-neo-glass-card'
                    }`}
                  >
                    <div className="relative z-10 flex h-full flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#DCE6F8] bg-white shadow-sm">
                            <PlatformIcon os={platform.os} />
                          </span>
                          <div>
                            <h3 className="text-[18px] font-bold leading-tight text-rx-navy">
                              {platform.name}
                            </h3>
                            <p className="text-[11.5px] text-rx-muted">
                              {platform.subtitle} &middot; {platform.architecture}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                            BADGE_CLASS[platform.badgeTone]
                          }`}
                        >
                          {platform.badge}
                        </span>
                        {isDetected ? (
                          <span className="inline-flex rounded-full bg-rx-blue px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
                            {deviceInfo?.cardBadgeLabel || 'Recommended'}
                          </span>
                        ) : null}
                      </div>

                      <p className="mt-3.5 text-[13px] leading-relaxed text-rx-body">
                        {platform.notes}
                      </p>

                      <div className="mt-auto space-y-2 border-t border-[#E6ECF5] pt-5">
                        {platform.primaryOption.url ? (
                          <a
                            href={platform.primaryOption.url}
                            download
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold transition ${
                              isDetected
                                ? 'rx-btn-3d bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                                : 'bg-rx-navy text-white hover:bg-rx-blue'
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 truncate">
                              <DownloadIcon className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate">{platform.primaryOption.shortLabel}</span>
                            </span>
                            <span className="shrink-0 text-[11px] font-medium opacity-85">
                              {platform.primaryOption.sizeLabel}
                            </span>
                          </a>
                        ) : (
                          <span className="flex w-full items-center justify-center rounded-xl border border-[#DCE6F8] bg-rx-section px-4 py-2.5 text-xs font-medium text-rx-muted">
                            {platform.primaryOption.format} (Build Pending)
                          </span>
                        )}

                        {platform.secondaryOptions.map((opt) =>
                          opt.url ? (
                            <a
                              key={opt.id}
                              href={opt.url}
                              download
                              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#DCE6F8] bg-white px-4 py-2 text-[12px] font-semibold text-rx-navy transition hover:border-[#93C5FD] hover:bg-rx-blue-light hover:text-rx-blue"
                            >
                              <span className="truncate">{opt.label}</span>
                              <span className="shrink-0 text-[11px] font-medium text-rx-muted">
                                {opt.sizeLabel}
                              </span>
                            </a>
                          ) : (
                            <div key={opt.id} className="text-center text-xs text-rx-muted">
                              {opt.label}: {opt.fileName}
                            </div>
                          ),
                        )}
                      </div>
                    </div>
                  </Tilt3DCard>
                </Reveal3D>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 3: Interactive Quick Setup Guide */}
      <section
        id="install-guide"
        aria-labelledby="install-guide-heading"
        className="bg-gradient-to-b from-white via-[#F5F8FF]/70 to-white py-12 sm:py-14"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
              Quick Setup
            </span>
            <h2
              id="install-guide-heading"
              className="mt-3 text-balance text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
            >
              Up and running in under two minutes.
            </h2>
            <p className="mt-2 text-balance text-[14.5px] leading-relaxed text-rx-body">
              Select your operating system for native permission setup and integrity verification.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Operating system setup guides"
            className="rx-no-scrollbar mt-7 flex items-center justify-start gap-2.5 overflow-x-auto py-2 sm:justify-center"
          >
            {GUIDE_ORDER.map((os, idx) => {
              const active = guideOs === os;
              return (
                <button
                  key={os}
                  ref={(el) => {
                    guideTabRefs.current[idx] = el;
                  }}
                  id={`guide-tab-${os}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`guide-panel-${os}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setGuideOs(os)}
                  onKeyDown={(e) => handleGuideKeyDown(e, idx)}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-5 py-2 text-[13px] font-semibold transition-all duration-200 ${
                    active
                      ? 'rx-btn-3d border-[#1D4ED8] bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                      : 'border-[#DCE6F8] bg-white/90 text-rx-navy shadow-sm hover:-translate-y-0.5 hover:border-[#93C5FD]'
                  }`}
                >
                  <span>{INSTALL_GUIDES[os].label}</span>
                </button>
              );
            })}
          </div>

          <div
            id={`guide-panel-${activeGuide.os}`}
            role="tabpanel"
            aria-labelledby={`guide-tab-${activeGuide.os}`}
            className="rx-neo-glass-card mt-6 rounded-2xl p-6 sm:p-8"
          >
            <div className="grid gap-6 md:grid-cols-3">
              {activeGuide.steps.map((step) => (
                <div key={step.number} className="flex flex-col">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-rx-blue text-[13px] font-bold text-white shadow-sm">
                    {step.number}
                  </span>
                  <h3 className="mt-3 text-[15.5px] font-bold text-rx-navy">{step.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-rx-body">{step.detail}</p>
                </div>
              ))}
            </div>

            <div className="mt-6 flex flex-col items-start justify-between gap-3 rounded-xl border border-[#DCE6F8] bg-[#0F172A] px-4 py-3.5 text-white sm:flex-row sm:items-center">
              <div className="min-w-0">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-sky-300">
                  {activeGuide.verifyLabel}
                </p>
                <code className="mt-1 block break-all font-mono text-[12px] text-slate-100">
                  {activeGuide.verifyCommand}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText(`cmd-${activeGuide.os}`, activeGuide.verifyCommand)}
                className="shrink-0 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-white/20"
              >
                {copiedKey === `cmd-${activeGuide.os}` ? 'Copied' : 'Copy Command'}
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Verified SHA-256 Checksums */}
      <section
        id="checksums"
        aria-labelledby="checksums-heading"
        className="scroll-mt-24 bg-white py-10 sm:py-12"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-2xl border border-[#DCE6F8] bg-white p-6 shadow-[0_14px_40px_-24px_rgba(21,94,239,0.22)] sm:p-8">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <div>
                <h2 id="checksums-heading" className="text-[20px] font-bold text-rx-navy">
                  SHA-256 Integrity Checksums (v{APP_VERSION})
                </h2>
                <p className="mt-1 text-[13.5px] text-rx-body">
                  Verify downloaded installers against the published GitHub Release digests before
                  running.
                </p>
              </div>
              <a
                href={releasesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="whitespace-nowrap text-[12.5px] font-semibold text-rx-blue hover:underline"
              >
                View on GitHub Releases &rarr;
              </a>
            </div>

            <div className="mt-6 overflow-x-auto">
              <table className="w-full min-w-[660px] table-fixed border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E6ECF5] text-rx-muted">
                    <th className="w-[11%] py-2.5 pr-3 font-semibold">Platform</th>
                    <th className="w-[26%] py-2.5 pr-3 font-semibold">File</th>
                    <th className="w-[9%] py-2.5 pr-3 font-semibold">Size</th>
                    <th className="w-[45%] py-2.5 pr-3 font-semibold">SHA-256 Digest</th>
                    <th className="w-[9%] py-2.5 text-right font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9]">
                  {catalog.flatMap((platform) =>
                    [platform.primaryOption, ...platform.secondaryOptions].map((opt) => (
                      <tr key={opt.id} className="hover:bg-[#F8FAFF]">
                        <td className="py-3 pr-3 align-top font-semibold text-rx-navy">
                          {platform.name}
                        </td>
                        <td className="break-words py-3 pr-3 align-top font-mono text-rx-body">
                          {opt.fileName}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3 align-top text-rx-muted">
                          {opt.sizeLabel}
                        </td>
                        <td className="break-all py-3 pr-3 align-top font-mono text-[11px] leading-relaxed text-rx-muted">
                          {opt.sha256}
                        </td>
                        <td className="py-3 text-right align-top">
                          <button
                            type="button"
                            onClick={() => copyText(opt.id, opt.sha256)}
                            aria-label={`Copy SHA-256 checksum for ${opt.fileName}`}
                            className="rounded-md border border-[#DCE6F8] bg-white px-2 py-1 text-[10.5px] font-semibold text-rx-navy transition hover:border-[#93C5FD] hover:text-rx-blue"
                          >
                            {copiedKey === opt.id ? 'Copied' : 'Copy'}
                          </button>
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Section 5: Bottom Electric-Blue Gradient CTA */}
      <section aria-labelledby="dl-cta-heading" className="bg-white pb-14 pt-4 sm:pb-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0B3EA8] via-[#155EEF] to-[#0A369D] px-7 py-8 text-white shadow-[0_24px_54px_-18px_rgba(21,94,239,0.58)] sm:px-10 sm:py-10">
            <div
              className="pointer-events-none absolute -right-12 -top-16 h-60 w-60 rounded-full border border-white/15 bg-white/10 blur-sm"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute bottom-0 left-1/3 h-40 w-80 rounded-full bg-[#38BDF8]/20 blur-2xl"
              aria-hidden="true"
            />
            <div
              className="rx-3d-grid-light pointer-events-none absolute inset-0 opacity-30"
              style={{
                maskImage:
                  'radial-gradient(ellipse 80% 90% at 80% 50%, black 15%, transparent 82%)',
                WebkitMaskImage:
                  'radial-gradient(ellipse 80% 90% at 80% 50%, black 15%, transparent 82%)',
              }}
              aria-hidden="true"
            />
            <div
              className="rx-cta-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent"
              aria-hidden="true"
            />

            <div className="relative flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-xl">
                <h2
                  id="dl-cta-heading"
                  className="text-[24px] font-bold tracking-tight text-white sm:text-[28px]"
                >
                  Need a walkthrough of permissions &amp; encryption?
                </h2>
                <p className="mt-1.5 text-[14px] text-blue-100">
                  Explore how RemoteX verifies device identity, requests host approval, and streams
                  encrypted peer-to-peer sessions.
                </p>
              </div>

              <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
                <Link
                  href="/how-it-works"
                  className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg bg-white px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-[0_10px_24px_-8px_rgba(16,24,40,0.45)] transition hover:-translate-y-0.5 hover:bg-blue-50 sm:w-auto"
                >
                  See How It Works
                </Link>
                <Link
                  href="/security"
                  className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg border border-white/40 bg-white/10 px-5 py-2.5 text-[13.5px] font-semibold text-white backdrop-blur-sm transition hover:-translate-y-0.5 hover:bg-white/20 sm:w-auto"
                >
                  Explore Security Architecture
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
