'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { APP_VERSION, detectClientOs, getDownloadCatalog, type ClientOs } from '../lib/downloads';
import { PlatformDownloadCard } from './PlatformDownloadCard';
import { Reveal3D } from './Reveal3D';

export function PlatformDownloadSection() {
  const [clientOs, setClientOs] = useState<ClientOs>('macos');
  const catalog = getDownloadCatalog();

  useEffect(() => {
    const detected = detectClientOs();
    if (detected !== 'unknown') {
      setClientOs(detected);
    }
  }, []);

  return (
    <section id="download" aria-labelledby="download-heading" className="bg-white py-6">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="relative rounded-2xl border border-[#DCEAFE] bg-[#EEF5FF] px-6 py-7 shadow-[0_14px_40px_-24px_rgba(21,94,239,0.28)] sm:px-8 sm:py-8 lg:px-10 lg:py-9">
            {/* Subtle 3D architectural grid texture */}
            <div
              className="rx-3d-grid-bg pointer-events-none absolute inset-0 rounded-2xl opacity-45"
              style={{
                maskImage:
                  'radial-gradient(ellipse 75% 85% at 70% 50%, black 15%, transparent 85%)',
                WebkitMaskImage:
                  'radial-gradient(ellipse 75% 85% at 70% 50%, black 15%, transparent 85%)',
              }}
              aria-hidden="true"
            />

            <div className="relative grid items-center gap-8 lg:grid-cols-12">
              {/* Left Copy */}
              <div className="lg:col-span-4">
                <h2
                  id="download-heading"
                  className="text-[26px] font-bold leading-[1.18] tracking-tight text-rx-navy sm:text-[29px]"
                >
                  Download RemoteX for your platform.
                </h2>
                <p className="mt-3 text-[13.5px] leading-relaxed text-rx-body">
                  Get the native RemoteX application for your operating system and start exploring
                  secure remote access.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-rx-body">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-rx-navy">
                    <span className="h-2 w-2 rounded-full bg-rx-success" aria-hidden="true" />
                    Verified v{APP_VERSION} installers
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    |
                  </span>
                  <Link
                    href="/download#checksums"
                    className="font-medium text-rx-blue hover:underline"
                  >
                    SHA-256 checksums
                  </Link>
                </div>
              </div>

              {/* Right 3 Platform Cards with interactive 3D tilt */}
              <div className="grid items-stretch gap-3.5 sm:grid-cols-3 lg:col-span-8">
                {catalog.map((platform) => (
                  <PlatformDownloadCard
                    key={platform.os}
                    platform={platform}
                    isRecommended={clientOs === platform.os}
                    appVersion={APP_VERSION}
                  />
                ))}
              </div>
            </div>
          </div>
        </Reveal3D>
      </div>
    </section>
  );
}
