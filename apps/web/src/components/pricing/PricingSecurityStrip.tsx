'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Reveal3D } from '../Reveal3D';
import { Tilt3DCard } from '../Tilt3DCard';

export function PricingSecurityStrip() {
  return (
    <section aria-labelledby="no-paywall-heading" className="bg-white py-6 sm:py-8">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="relative overflow-hidden rounded-2xl border border-[#DCE6F8] bg-gradient-to-r from-[#EEF5FF]/90 via-white/95 to-[#EEF5FF]/90 px-6 py-7 shadow-[0_18px_48px_-22px_rgba(21,94,239,0.28)] backdrop-blur-md sm:px-8 sm:py-8 lg:px-10">
            <div
              className="rx-3d-grid-bg pointer-events-none absolute inset-0 opacity-35"
              style={{
                maskImage:
                  'radial-gradient(ellipse 65% 85% at 18% 50%, black 15%, transparent 80%)',
                WebkitMaskImage:
                  'radial-gradient(ellipse 65% 85% at 18% 50%, black 15%, transparent 80%)',
              }}
              aria-hidden="true"
            />

            <div className="relative grid items-center gap-6 lg:grid-cols-12">
              <div className="flex justify-center lg:col-span-3">
                <Tilt3DCard maxTilt={10} glare={false}>
                  <div className="relative flex h-32 w-32 items-center justify-center sm:h-36 sm:w-36">
                    <div
                      className="pointer-events-none absolute inset-2 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.34),rgba(21,94,239,0.1)_55%,transparent_75%)] blur-xl"
                      aria-hidden="true"
                    />
                    <Image
                      src="/images/icon-3d-shield.webp"
                      alt="3D crystal security shield included on every plan"
                      width={160}
                      height={160}
                      unoptimized
                      className="rx-float-slow relative h-28 w-28 select-none object-contain drop-shadow-[0_16px_26px_rgba(21,94,239,0.3)] sm:h-32 sm:w-32"
                    />
                  </div>
                </Tilt3DCard>
              </div>

              <div className="lg:col-span-6">
                <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-semibold text-rx-success">
                  Included on Every Tier
                </span>
                <h2
                  id="no-paywall-heading"
                  className="mt-2.5 text-[24px] font-bold leading-tight tracking-tight text-rx-navy sm:text-[27px]"
                >
                  Security is never paywalled.
                </h2>
                <p className="mt-2 text-[13.5px] leading-relaxed text-rx-body">
                  Starter Free receives the exact same Ed25519 device identity, signed WebRTC
                  DTLS-SRTP media, explicit host consent, OS-native privacy boundaries, and zero
                  server screen storage as Pro and Business.
                </p>
              </div>

              <div className="flex lg:col-span-3 lg:justify-end">
                <Link
                  href="/security"
                  className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#DCE6F8] bg-white px-4 py-3 text-[13px] font-semibold text-rx-navy shadow-sm transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:text-rx-blue lg:w-auto"
                >
                  <span>Inspect Security Architecture</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
              </div>
            </div>
          </div>
        </Reveal3D>
      </div>
    </section>
  );
}
