'use client';

import Link from 'next/link';
import { AppleIcon, LinuxIcon } from '../BrandMark';
import { Reveal3D } from '../Reveal3D';
import { Tilt3DCard } from '../Tilt3DCard';
import { PLATFORM_PERMISSIONS } from './howItWorksData';

function WindowsBlueIcon({ className = 'h-6 w-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="#00A4EF" className={className} aria-hidden="true">
      <path d="M3 5.5L10.4 4.5v7.1H3V5.5zm8.4-1.1L21 3v8.6h-9.6V4.4zM3 12.6h7.4v7.1L3 18.7v-6.1zm8.4 0H21V21l-9.6-1.4v-7z" />
    </svg>
  );
}

function OsIcon({ os }: { os: 'macos' | 'windows' | 'linux' }) {
  if (os === 'macos') return <AppleIcon className="h-6 w-6 text-rx-navy" />;
  if (os === 'windows') return <WindowsBlueIcon className="h-6 w-6" />;
  return <LinuxIcon className="h-6 w-6 text-rx-navy" />;
}

export function PlatformPermissionsGrid() {
  return (
    <section aria-labelledby="os-permissions-heading" className="bg-white py-12 sm:py-14">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
              OS-Native Trust
            </span>
            <h2
              id="os-permissions-heading"
              className="mt-3 text-balance text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
            >
              Built for each operating system&rsquo;s real permission model.
            </h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-rx-body">
              Native platform integrations respect each operating system&rsquo;s built-in privacy
              and permission controls without brittle workarounds.
            </p>
          </div>
        </Reveal3D>

        <div className="mt-9 grid items-stretch gap-5 md:grid-cols-3">
          {PLATFORM_PERMISSIONS.map((item, idx) => (
            <Reveal3D key={item.os} delayMs={idx * 90} className="h-full">
              <Tilt3DCard
                as="article"
                maxTilt={5.5}
                className="rx-neo-glass-card flex h-full flex-col rounded-2xl p-6"
              >
                <div className="relative z-10 flex h-full flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#DCE6F8] bg-white shadow-sm">
                        <OsIcon os={item.os} />
                      </span>
                      <div>
                        <h3 className="text-[17px] font-bold leading-tight text-rx-navy">
                          {item.name}
                        </h3>
                        <p className="text-[11.5px] text-rx-muted">{item.subtitle}</p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        item.status === 'Available'
                          ? 'border-emerald-200 bg-emerald-50 text-rx-success'
                          : 'border-[#BFDBFE] bg-[#EFF6FF] text-rx-blue'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>

                  <dl className="mt-5 space-y-2.5 border-y border-[#E6ECF5] py-4 text-[12.5px]">
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-rx-muted">Capture</dt>
                      <dd className="text-right font-semibold text-rx-navy">{item.capture}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-rx-muted">Encoder</dt>
                      <dd className="text-right font-semibold text-rx-navy">{item.encode}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-rx-muted">Input</dt>
                      <dd className="text-right font-semibold text-rx-navy">{item.input}</dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <dt className="text-rx-muted">Key Vault</dt>
                      <dd className="text-right font-semibold text-rx-navy">{item.keystore}</dd>
                    </div>
                  </dl>

                  <p className="mt-4 text-[12.5px] leading-relaxed text-rx-body">{item.consent}</p>

                  <div className="mt-auto pt-4">
                    <Link
                      href="/download"
                      className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-rx-blue hover:underline"
                    >
                      <span>Download for {item.name}</span>
                      <span aria-hidden="true">&rarr;</span>
                    </Link>
                  </div>
                </div>
              </Tilt3DCard>
            </Reveal3D>
          ))}
        </div>
      </div>
    </section>
  );
}
