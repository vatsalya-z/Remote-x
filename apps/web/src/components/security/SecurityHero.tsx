'use client';

import gsap from 'gsap';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import {
  CanvasErrorBoundary,
  useIsCompactViewport,
  usePrefersReducedMotion,
  useWebGLSupport,
} from '../features/WebGLGuard';

const Ambient3DOrbitCanvas = dynamic(() => import('../Ambient3DOrbitCanvas'), {
  ssr: false,
});

const HERO_PILLS = ['Ed25519 Identity', 'Signed DTLS-SRTP', 'Zero Screen Storage'];

export function SecurityHero() {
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
      gsap.from('.rx-sec-stagger', {
        y: 20,
        opacity: 0,
        duration: 0.65,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-sec-center', {
        y: 30,
        scale: 0.9,
        opacity: 0,
        duration: 0.92,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-sec-chip', {
        scale: 0.68,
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
        <div className="lg:col-span-6">
          <span className="rx-sec-stagger inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-rx-blue shadow-sm backdrop-blur">
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-rx-blue"
              aria-hidden="true"
            />
            <span>Security Architecture</span>
          </span>

          <h1 className="rx-sec-stagger mt-4 text-[38px] font-extrabold leading-[1.06] tracking-[-0.03em] text-rx-navy sm:text-[46px] lg:text-[52px]">
            Cryptographic trust,&nbsp;
            <span className="text-rx-blue">never hidden access.</span>
          </h1>

          <p className="rx-sec-stagger mt-4 max-w-[490px] text-[15.5px] leading-[1.6] text-rx-body">
            RemoteX is built around hardware-backed Ed25519 device identity, signed DTLS-SRTP media
            handshakes, strict OS permission models, and zero server-side screen storage.
          </p>

          <div className="rx-sec-stagger mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="/download#checksums"
              className="rx-btn-3d inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-b from-[#2563EB] to-rx-blue px-5 py-2.5 text-[13.5px] font-semibold text-white sm:w-auto"
            >
              <span>Verify Checksums</span>
              <span aria-hidden="true">&rarr;</span>
            </Link>
            <a
              href="#defense-layers"
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#DCE6F8] bg-white/90 px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-white sm:w-auto"
            >
              <span>Inspect 5 Layers</span>
              <span aria-hidden="true">&darr;</span>
            </a>
          </div>

          <div className="rx-sec-stagger mt-6 flex flex-wrap items-center gap-2">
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

        {/* Right — Ultra-Realistic 3D Sapphire Vault Shield + Live WebGL Orbital FX */}
        <div
          ref={stageRef}
          className="rx-perspective-stage relative mx-auto flex h-[300px] w-full max-w-[520px] items-center justify-center sm:h-[380px] lg:col-span-6 lg:h-[430px]"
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
            <div className="pointer-events-none absolute -inset-4 z-0 opacity-90">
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
            className="pointer-events-none absolute inset-6 rounded-full bg-[radial-gradient(circle_at_var(--rx-sheen-x)_var(--rx-sheen-y),rgba(56,189,248,0.34),rgba(21,94,239,0.12)_50%,transparent_72%)] blur-2xl"
            aria-hidden="true"
          />

          <div
            className="rx-sec-center rx-preserve-3d relative z-10 flex h-[270px] w-[270px] items-center justify-center sm:h-[340px] sm:w-[340px] lg:h-[380px] lg:w-[380px]"
            style={{
              transform:
                'rotateY(calc(var(--rx-px) * 9deg)) rotateX(calc(var(--rx-py) * -7deg)) translateY(calc(var(--rx-sp) * -26px))',
            }}
          >
            {/* Dual tilted 3D neon orbital rings */}
            <div
              className="rx-orbit-ring pointer-events-none absolute h-[285px] w-[285px] rounded-full border-2 border-[#60A5FA]/55 shadow-[0_0_20px_rgba(21,94,239,0.28)] sm:h-[340px] sm:w-[340px]"
              aria-hidden="true"
            >
              <span className="absolute -top-1.5 left-1/2 h-3 w-3 -translate-x-1/2 rounded-full bg-rx-blue shadow-[0_0_12px_rgba(21,94,239,0.95)]" />
            </div>
            <div
              className="rx-orbit-ring-rev pointer-events-none absolute h-[310px] w-[310px] rounded-full border border-dashed border-[#38BDF8]/50 sm:h-[372px] sm:w-[372px]"
              aria-hidden="true"
            >
              <span className="absolute -bottom-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.85)]" />
            </div>

            <div className="rx-shield-levitate relative h-[250px] w-[250px] sm:h-[310px] sm:w-[310px] lg:h-[345px] lg:w-[345px]">
              <Image
                src="/images/security-hero-vault.webp"
                alt="Ultra-realistic 3D frosted sapphire security shield framed by a brushed titanium lock ring and embedded silver padlock"
                width={500}
                height={500}
                priority
                unoptimized
                sizes="(min-width: 1024px) 345px, 280px"
                className="h-full w-full select-none object-contain drop-shadow-[0_28px_46px_rgba(21,94,239,0.32)]"
              />
            </div>
          </div>

          {/* 3 Compact Floating Glass Chips */}
          <div
            className="rx-sec-chip pointer-events-none absolute left-0 top-6 z-20 hidden sm:block"
            style={{
              transform:
                'translate3d(calc(var(--rx-px) * -16px), calc(var(--rx-py) * -12px + var(--rx-sp) * -22px), 62px)',
            }}
            aria-hidden="true"
          >
            <div className="rx-chip-float-a rounded-full border border-white/85 bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.28)] backdrop-blur-md">
              OS Keychain / DPAPI
            </div>
          </div>

          <div
            className="rx-sec-chip pointer-events-none absolute right-0 top-10 z-20 hidden sm:block"
            style={{
              transform:
                'translate3d(calc(var(--rx-px) * 18px), calc(var(--rx-py) * -10px + var(--rx-sp) * -26px), 68px)',
            }}
            aria-hidden="true"
          >
            <div className="rx-chip-float-b rounded-full border border-white/85 bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.28)] backdrop-blur-md">
              Signed DTLS Fingerprint
            </div>
          </div>

          <div
            className="rx-sec-chip pointer-events-none absolute bottom-3 left-1/2 z-20 hidden -translate-x-1/2 sm:block"
            style={{
              transform:
                'translateX(-50%) translate3d(calc(var(--rx-px) * 10px), calc(var(--rx-py) * 8px + var(--rx-sp) * -18px), 74px)',
            }}
            aria-hidden="true"
          >
            <div className="inline-flex items-center gap-2 rounded-full border border-[#DBEAFE] bg-white/92 px-3.5 py-1.5 text-[11px] font-semibold text-rx-navy shadow-[0_14px_28px_-10px_rgba(21,94,239,0.3)] backdrop-blur-md">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rx-success shadow-[0_0_0_3px_rgba(22,163,74,0.2)]" />
              <span>Host Approval Enforced</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
