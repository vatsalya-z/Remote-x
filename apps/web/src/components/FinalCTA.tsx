import Link from 'next/link';
import { DownloadIcon } from './BrandMark';
import { Reveal3D } from './Reveal3D';

export function FinalCTA() {
  return (
    <section aria-labelledby="cta-heading" className="bg-white py-10 sm:py-12">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0B3EA8] via-[#155EEF] to-[#0A369D] px-7 py-8 text-white shadow-[0_22px_50px_-18px_rgba(21,94,239,0.58)] sm:px-10 sm:py-9">
            {/* Subtle 3D perspective grid lines */}
            <div
              className="rx-3d-grid-light pointer-events-none absolute inset-0 opacity-35"
              style={{
                maskImage:
                  'radial-gradient(ellipse 80% 90% at 85% 50%, black 15%, transparent 82%)',
                WebkitMaskImage:
                  'radial-gradient(ellipse 80% 90% at 85% 50%, black 15%, transparent 82%)',
              }}
              aria-hidden="true"
            />
            {/* Animated light shimmer wave */}
            <div
              className="rx-cta-shimmer pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/15 to-transparent"
              aria-hidden="true"
            />

            <div className="relative flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-lg">
                <h2
                  id="cta-heading"
                  className="text-[24px] font-bold tracking-tight text-white sm:text-[28px]"
                >
                  Ready to take control anywhere?
                </h2>
                <p className="mt-1.5 text-[13.5px] text-blue-100">
                  Discover a faster, more secure way to connect to your devices with RemoteX.
                </p>
              </div>

              <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
                <Link
                  href="/download"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-white px-5 py-2.5 text-[13px] font-semibold text-rx-navy shadow-[0_10px_24px_-8px_rgba(16,24,40,0.45)] transition hover:-translate-y-0.5 hover:bg-blue-50 sm:w-auto"
                >
                  <DownloadIcon className="h-4 w-4 text-rx-navy" />
                  <span>Download RemoteX</span>
                </Link>
                <Link
                  href="/pricing"
                  className="inline-flex w-full items-center justify-center rounded-lg border border-white/40 bg-white/10 px-5 py-2.5 text-[13px] font-semibold text-white backdrop-blur-sm transition hover:-translate-y-0.5 hover:bg-white/20 sm:w-auto"
                >
                  Explore Pricing
                </Link>
              </div>
            </div>
          </div>
        </Reveal3D>
      </div>
    </section>
  );
}
