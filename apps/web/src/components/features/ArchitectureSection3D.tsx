'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { CheckCircleIcon } from '../BrandMark';
import { Tilt3DCard } from '../Tilt3DCard';
import { ARCHITECTURE_INDICATORS } from './featuresData';
import { usePrefersReducedMotion } from './WebGLGuard';

gsap.registerPlugin(ScrollTrigger);

export function ArchitectureSection3D() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    if (reducedMotion || !sectionRef.current) return;
    const ctx = gsap.context(() => {
      gsap.from('.rx-arch-chip', {
        y: 34,
        scale: 0.84,
        opacity: 0,
        rotationY: -16,
        duration: 0.9,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 82%',
          once: true,
        },
      });
      gsap.from('.rx-arch-copy', {
        y: 18,
        opacity: 0,
        duration: 0.65,
        stagger: 0.08,
        delay: 0.12,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        scrollTrigger: {
          trigger: sectionRef.current,
          start: 'top 82%',
          once: true,
        },
      });
    }, sectionRef);

    return () => ctx.revert();
  }, [reducedMotion]);

  return (
    <section
      ref={sectionRef}
      aria-labelledby="architecture-heading"
      className="bg-white py-8 sm:py-10"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-2xl border border-[#DCE6F8] bg-gradient-to-r from-[#EEF5FF]/90 via-white/95 to-[#EEF5FF]/90 px-6 py-7 shadow-[0_18px_48px_-22px_rgba(21,94,239,0.28)] backdrop-blur-md sm:px-8 sm:py-8 lg:px-10">
          <div
            className="rx-3d-grid-bg pointer-events-none absolute inset-0 opacity-35"
            style={{
              maskImage: 'radial-gradient(ellipse 65% 85% at 18% 50%, black 15%, transparent 80%)',
              WebkitMaskImage:
                'radial-gradient(ellipse 65% 85% at 18% 50%, black 15%, transparent 80%)',
            }}
            aria-hidden="true"
          />

          <div className="relative grid items-center gap-6 lg:grid-cols-12">
            {/* Left — Ultra-Realistic 3D Studio RX Layered Chip with Orbital Light Rings */}
            <div className="rx-perspective-stage flex justify-center lg:col-span-3">
              <Tilt3DCard
                maxTilt={12}
                glare={false}
                className="rx-arch-chip relative flex items-center justify-center"
              >
                <div className="rx-preserve-3d relative flex h-[196px] w-[196px] items-center justify-center sm:h-[214px] sm:w-[214px]">
                  {/* Ambient electric-blue halo */}
                  <div
                    className="pointer-events-none absolute inset-4 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.34),rgba(21,94,239,0.12)_52%,transparent_74%)] blur-xl"
                    aria-hidden="true"
                  />

                  {/* Dual tilted 3D neon orbital rings */}
                  <div
                    className="rx-orbit-ring pointer-events-none absolute h-[192px] w-[192px] rounded-full border border-[#60A5FA]/55 shadow-[0_0_16px_rgba(21,94,239,0.25)]"
                    aria-hidden="true"
                  >
                    <span className="absolute -top-1 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-rx-blue shadow-[0_0_10px_rgba(21,94,239,0.9)]" />
                  </div>
                  <div
                    className="rx-orbit-ring-rev pointer-events-none absolute h-[214px] w-[214px] rounded-full border border-dashed border-[#38BDF8]/45"
                    aria-hidden="true"
                  />

                  {/* Ultra-realistic brushed metal & cyan glowing RX processor */}
                  <div className="rx-shield-levitate relative h-[184px] w-[184px] sm:h-[204px] sm:w-[204px]">
                    <Image
                      src="/images/features-rx-chip.webp"
                      alt="Ultra-realistic 3D layered metallic RemoteX RX processor chip on frosted crystal glass"
                      width={420}
                      height={420}
                      unoptimized
                      sizes="204px"
                      className="h-full w-full select-none object-contain drop-shadow-[0_22px_34px_rgba(21,94,239,0.34)]"
                    />
                  </div>
                </div>
              </Tilt3DCard>
            </div>

            {/* Center — Copy & 2x2 Tech Indicators */}
            <div className="lg:col-span-6">
              <h2
                id="architecture-heading"
                className="rx-arch-copy text-[24px] font-bold leading-tight tracking-tight text-rx-navy sm:text-[27px]"
              >
                Built on a Modern, Secure Architecture
              </h2>
              <p className="rx-arch-copy mt-2.5 text-[13.5px] leading-relaxed text-rx-body">
                RemoteX is built on a lightweight native engine, encrypted direct streaming, and
                platform-specific integrations to deliver a responsive remote access experience.
              </p>

              <ul className="rx-arch-copy mt-4 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                {ARCHITECTURE_INDICATORS.map((item) => (
                  <li
                    key={item}
                    className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-rx-navy"
                  >
                    <CheckCircleIcon className="h-4 w-4 shrink-0 text-rx-blue" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Right — Single-line CTA */}
            <div className="rx-arch-copy flex lg:col-span-3 lg:justify-end">
              <Link
                href="/security"
                className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#DCE6F8] bg-white px-4 py-3 text-[13px] font-semibold text-rx-navy shadow-sm transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:text-rx-blue lg:w-auto"
              >
                <span>Explore Security Overview</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
