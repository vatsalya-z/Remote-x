'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Reveal3D } from '../Reveal3D';
import { Tilt3DCard } from '../Tilt3DCard';

export function VerificationStripSection() {
  return (
    <section aria-labelledby="verify-heading" className="bg-white py-8 sm:py-10">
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
                <Tilt3DCard maxTilt={10} glare={false} className="relative">
                  <div className="relative flex h-40 w-40 items-center justify-center sm:h-44 sm:w-44">
                    <div
                      className="pointer-events-none absolute inset-3 rounded-full bg-[radial-gradient(circle,rgba(56,189,248,0.34),rgba(21,94,239,0.12)_52%,transparent_74%)] blur-xl"
                      aria-hidden="true"
                    />
                    <Image
                      src="/images/features-rx-chip.webp"
                      alt="3D layered metallic RemoteX RX verification chip"
                      width={320}
                      height={320}
                      unoptimized
                      className="rx-float-slow relative h-36 w-36 select-none object-contain drop-shadow-[0_18px_30px_rgba(21,94,239,0.3)] sm:h-40 sm:w-40"
                    />
                  </div>
                </Tilt3DCard>
              </div>

              <div className="lg:col-span-6">
                <span className="inline-flex rounded-full border border-[#BFDBFE] bg-white px-2.5 py-0.5 text-[10.5px] font-semibold text-rx-blue shadow-sm">
                  Supply Chain Transparency
                </span>
                <h2
                  id="verify-heading"
                  className="mt-2.5 text-[24px] font-bold leading-tight tracking-tight text-rx-navy sm:text-[27px]"
                >
                  Verify every installer before you run it.
                </h2>
                <p className="mt-2 text-[13.5px] leading-relaxed text-rx-body">
                  Every published v0.1.0 installer for macOS, Windows, and Linux includes its
                  verified 64-character SHA-256 digest. External third-party audit reports will be
                  linked here as soon as formal reviews conclude.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] font-medium text-rx-muted">
                  <code className="rounded-md border border-[#DCE6F8] bg-white px-2 py-1 text-rx-navy">
                    shasum -a 256
                  </code>
                  <code className="rounded-md border border-[#DCE6F8] bg-white px-2 py-1 text-rx-navy">
                    Get-FileHash -Algorithm SHA256
                  </code>
                </div>
              </div>

              <div className="flex lg:col-span-3 lg:justify-end">
                <Link
                  href="/download#checksums"
                  className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#DCE6F8] bg-white px-4 py-3 text-[13px] font-semibold text-rx-navy shadow-sm transition hover:-translate-y-0.5 hover:border-[#93C5FD] hover:text-rx-blue lg:w-auto"
                >
                  <span>View SHA-256 Checksums</span>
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
