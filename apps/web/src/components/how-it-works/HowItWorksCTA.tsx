'use client';

import Link from 'next/link';
import { DownloadIcon } from '../BrandMark';

export function HowItWorksCTA() {
  return (
    <section aria-labelledby="hiw-cta-heading" className="bg-white pb-14 pt-4 sm:pb-16">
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
              maskImage: 'radial-gradient(ellipse 80% 90% at 80% 50%, black 15%, transparent 82%)',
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
                id="hiw-cta-heading"
                className="text-[25px] font-bold tracking-tight text-white sm:text-[30px]"
              >
                Ready to experience permission-first remote access?
              </h2>
              <p className="mt-1.5 text-[14px] text-blue-100">
                Download RemoteX v0.1.0 for Windows or macOS, or inspect the cryptographic security
                architecture in depth.
              </p>
            </div>

            <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
              <Link
                href="/download"
                className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-white px-5 py-2.5 text-[13.5px] font-semibold text-rx-navy shadow-[0_10px_24px_-8px_rgba(16,24,40,0.45)] transition hover:-translate-y-0.5 hover:bg-blue-50 sm:w-auto"
              >
                <DownloadIcon className="h-4 w-4 text-rx-navy" />
                <span>Download RemoteX</span>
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
  );
}
