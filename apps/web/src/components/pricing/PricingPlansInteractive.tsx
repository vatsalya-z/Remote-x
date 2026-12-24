'use client';

import gsap from 'gsap';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CheckCircleIcon } from '../BrandMark';
import {
  CanvasErrorBoundary,
  useIsCompactViewport,
  usePrefersReducedMotion,
  useWebGLSupport,
} from '../features/WebGLGuard';
import { Tilt3DCard } from '../Tilt3DCard';
import { formatPlanPrice, PLAN_DISPLAY_META, type CurrencyCode, type PlanDto } from './pricingData';

const Ambient3DOrbitCanvas = dynamic(() => import('../Ambient3DOrbitCanvas'), {
  ssr: false,
});

interface PricingPlansInteractiveProps {
  plans: PlanDto[];
  isLiveCatalog: boolean;
}

export function PricingPlansInteractive({ plans, isLiveCatalog }: PricingPlansInteractiveProps) {
  const [currency, setCurrency] = useState<CurrencyCode>('USD');
  const sectionRef = useRef<HTMLElement | null>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const scrollProgressRef = useRef(0);

  const webglSupported = useWebGLSupport();
  const reducedMotion = usePrefersReducedMotion();
  const compact = useIsCompactViewport(768);

  useEffect(() => {
    if (reducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.rx-price-stagger', {
        y: 18,
        opacity: 0,
        duration: 0.62,
        stagger: 0.08,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
      gsap.from('.rx-price-card', {
        y: 24,
        opacity: 0,
        duration: 0.7,
        stagger: 0.1,
        delay: 0.16,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      });
    }, sectionRef);
    return () => ctx.revert();
  }, [reducedMotion]);

  useEffect(() => {
    if (reducedMotion) return;
    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointerRef.current.x = Math.max(-1, Math.min(1, (event.clientX / window.innerWidth) * 2 - 1));
      pointerRef.current.y = Math.max(
        -1,
        Math.min(1, (event.clientY / window.innerHeight) * 2 - 1),
      );
    };
    const handleScroll = () => {
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      scrollProgressRef.current = Math.max(0, Math.min(1, -rect.top / Math.max(rect.height, 1)));
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [reducedMotion]);

  return (
    <section
      ref={sectionRef}
      className="relative overflow-x-clip bg-gradient-to-b from-[#EEF5FF] via-[#F6F9FF] to-white pb-14 pt-10 sm:pb-16 sm:pt-12"
    >
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_62%_56%_at_50%_18%,rgba(59,130,246,0.16),rgba(191,219,254,0.1)_48%,transparent_75%)]"
        aria-hidden="true"
      />
      <div
        className="rx-3d-grid-bg pointer-events-none absolute inset-x-0 top-0 h-80 opacity-45"
        style={{
          maskImage: 'radial-gradient(ellipse 70% 70% at 50% 25%, black 15%, transparent 80%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 70% 70% at 50% 25%, black 15%, transparent 80%)',
        }}
        aria-hidden="true"
      />

      {webglSupported && !reducedMotion ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] opacity-60">
          <CanvasErrorBoundary fallback={null}>
            <Ambient3DOrbitCanvas
              variant="home"
              compact={compact}
              pointerRef={pointerRef}
              scrollProgressRef={scrollProgressRef}
            />
          </CanvasErrorBoundary>
        </div>
      ) : null}

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Hero Header */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="rx-price-stagger inline-flex items-center gap-2 rounded-full border border-[#BFDBFE] bg-white/90 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-rx-blue shadow-sm backdrop-blur">
            <span
              className="h-1.5 w-1.5 animate-pulse rounded-full bg-rx-blue"
              aria-hidden="true"
            />
            <span>Transparent Pricing</span>
          </span>

          <h1 className="rx-price-stagger mt-4 text-balance text-[38px] font-extrabold leading-[1.08] tracking-[-0.03em] text-rx-navy sm:text-[48px] lg:text-[52px]">
            Simple plans for&nbsp;
            <span className="text-rx-blue">every remote workflow.</span>
          </h1>

          <p className="rx-price-stagger mt-4 text-balance text-[15.5px] leading-[1.6] text-rx-body">
            Start free on up to 2 devices with full cryptographic security. Upgrade for expanded
            device quotas, priority relay routing, and higher API limits.
          </p>

          {/* Interactive Currency Switcher */}
          <div className="rx-price-stagger mt-7 flex flex-col items-center gap-3">
            <div
              role="radiogroup"
              aria-label="Select billing currency"
              className="inline-flex rounded-full border border-[#DCE6F8] bg-white/90 p-1 shadow-[0_8px_22px_-12px_rgba(21,94,239,0.22)] backdrop-blur-md"
            >
              {(
                [
                  { code: 'USD' as const, label: 'USD ($) · Stripe' },
                  { code: 'INR' as const, label: 'INR (₹) · Razorpay' },
                ] as const
              ).map((option) => {
                const active = currency === option.code;
                return (
                  <button
                    key={option.code}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setCurrency(option.code)}
                    className={`rounded-full px-4 py-2 text-[12.5px] font-semibold transition-all duration-200 sm:px-5 ${
                      active
                        ? 'rx-btn-3d bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                        : 'text-rx-body hover:text-rx-navy'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-rx-muted">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isLiveCatalog ? 'bg-rx-success' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              <span>
                {isLiveCatalog
                  ? 'Live prices synced from RemoteX billing catalogue'
                  : 'Authoritative prices configured via API at checkout'}
              </span>
            </span>
          </div>
        </div>

        {/* 3 Equal-Height 3D Tier Cards */}
        <div className="mt-10 grid items-stretch gap-6 lg:grid-cols-3">
          {plans.map((plan) => {
            const meta = PLAN_DISPLAY_META[plan.code] ?? PLAN_DISPLAY_META.free!;
            const priceLabel = formatPlanPrice(plan, currency);
            const hasNumericPrice = plan.monthlyPrices[currency] >= 0;

            return (
              <Tilt3DCard
                key={plan.code}
                as="article"
                maxTilt={4.5}
                className={`rx-price-card flex h-full flex-col rounded-2xl p-6 sm:p-7 ${
                  meta.highlighted
                    ? 'border border-[#60A5FA] bg-gradient-to-b from-white via-[#F5F9FF] to-[#EDF4FF] shadow-[0_24px_56px_-22px_rgba(21,94,239,0.42)] ring-1 ring-[#93C5FD]/60'
                    : 'rx-neo-glass-card'
                }`}
              >
                <div className="relative z-10 flex h-full flex-col [transform-style:preserve-3d]">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                          meta.highlighted
                            ? 'border-rx-blue bg-rx-blue text-white shadow-sm'
                            : 'border-[#DCE6F8] bg-white text-rx-blue'
                        }`}
                      >
                        {meta.badge}
                      </span>
                      <h2 className="mt-2.5 text-[21px] font-bold tracking-tight text-rx-navy">
                        {plan.name}
                      </h2>
                    </div>

                    <div className="shrink-0 [transform:translateZ(22px)]">
                      <Image
                        src={meta.icon}
                        alt={meta.iconAlt}
                        width={56}
                        height={56}
                        unoptimized
                        className="h-12 w-12 select-none object-contain drop-shadow-[0_10px_18px_rgba(21,94,239,0.22)] sm:h-14 sm:w-14"
                      />
                    </div>
                  </div>

                  <p className="mt-2 text-[13.5px] leading-relaxed text-rx-body">
                    {plan.description}
                  </p>

                  {/* Price Block */}
                  <div className="mt-5 border-y border-[#E6ECF5] py-4">
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={`font-extrabold tracking-tight text-rx-navy ${
                          hasNumericPrice ? 'text-[38px] leading-none' : 'text-[20px] leading-snug'
                        }`}
                      >
                        {priceLabel}
                      </span>
                      {hasNumericPrice ? (
                        <span className="text-[13px] font-medium text-rx-muted">/ month</span>
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-[11.5px] font-medium text-rx-muted">
                      {plan.monthlyPrices[currency] === 0
                        ? 'Free forever for personal use'
                        : `Billed monthly via ${currency === 'USD' ? 'Stripe' : 'Razorpay'}`}
                    </p>
                  </div>

                  {/* Entitlements */}
                  <ul className="mt-5 space-y-2.5 text-[13px]">
                    <li className="flex items-start gap-2.5 font-medium text-rx-navy">
                      <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-blue" />
                      <span>Up to {plan.entitlements.maxDevices} registered devices</span>
                    </li>
                    <li className="flex items-start gap-2.5 font-medium text-rx-navy">
                      <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-blue" />
                      <span>Full Ed25519 + DTLS-SRTP security</span>
                    </li>
                    <li className="flex items-start gap-2.5 font-medium text-rx-navy">
                      <CheckCircleIcon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          plan.entitlements.priorityRelay ? 'text-rx-blue' : 'text-slate-300'
                        }`}
                      />
                      <span className={plan.entitlements.priorityRelay ? '' : 'text-rx-muted'}>
                        {plan.entitlements.priorityRelay
                          ? 'Priority Coturn relay routing'
                          : 'Standard P2P + relay fallback'}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5 font-medium text-rx-navy">
                      <CheckCircleIcon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          plan.entitlements.allowMultiMonitor ? 'text-rx-blue' : 'text-slate-300'
                        }`}
                      />
                      <span className={plan.entitlements.allowMultiMonitor ? '' : 'text-rx-muted'}>
                        Multi-monitor support{' '}
                        {plan.entitlements.allowMultiMonitor ? (
                          <span className="ml-1 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold text-rx-blue">
                            Preview
                          </span>
                        ) : (
                          '— single display'
                        )}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5 font-medium text-rx-navy">
                      <CheckCircleIcon
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          plan.entitlements.allowFileTransfer ? 'text-rx-blue' : 'text-slate-300'
                        }`}
                      />
                      <span className={plan.entitlements.allowFileTransfer ? '' : 'text-rx-muted'}>
                        Encrypted file transfer{' '}
                        {plan.entitlements.allowFileTransfer ? (
                          <span className="ml-1 rounded-full border border-[#CBD5E1] bg-[#EEF2F6] px-1.5 py-0.5 text-[10px] font-semibold text-rx-body">
                            Coming Soon
                          </span>
                        ) : (
                          '— not included'
                        )}
                      </span>
                    </li>
                    <li className="flex items-start gap-2.5 font-medium text-rx-navy">
                      <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-rx-blue" />
                      <span>
                        {(plan.entitlements.publicApiMonthlyRequests ?? 1000).toLocaleString(
                          'en-US',
                        )}{' '}
                        monthly API requests
                      </span>
                    </li>
                  </ul>

                  <div className="mt-auto pt-6">
                    <Link
                      href={meta.ctaHref}
                      className={`inline-flex w-full items-center justify-center rounded-xl px-4 py-3 text-[13.5px] font-semibold transition ${
                        meta.highlighted
                          ? 'rx-btn-3d bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                          : 'border border-[#DCE6F8] bg-white text-rx-navy shadow-sm hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-rx-blue-light hover:text-rx-blue'
                      }`}
                    >
                      {meta.ctaLabel}
                    </Link>
                    <p className="mt-2 text-center text-[11px] text-rx-muted">{meta.footnote}</p>
                  </div>
                </div>
              </Tilt3DCard>
            );
          })}
        </div>
      </div>
    </section>
  );
}
