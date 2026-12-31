'use client';

import { useEffect, useRef, useState } from 'react';
import type { PlatformAvailability, PlatformDownload } from '../lib/downloads';
import { AppleIcon, ChevronDownIcon, DownloadIcon, LinuxIcon } from './BrandMark';
import { Tilt3DCard } from './Tilt3DCard';

function WindowsBlueIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="#00A4EF" className={className} aria-hidden="true">
      <path d="M3 5.5L10.4 4.5v7.1H3V5.5zm8.4-1.1L21 3v8.6h-9.6V4.4zM3 12.6h7.4v7.1L3 18.7v-6.1zm8.4 0H21V21l-9.6-1.4v-7z" />
    </svg>
  );
}

function PlatformBareIcon({ os }: { os: PlatformDownload['os'] }) {
  if (os === 'macos') return <AppleIcon className="h-8 w-8 text-[#101828]" />;
  if (os === 'windows') return <WindowsBlueIcon className="h-8 w-8" />;
  return <LinuxIcon className="h-8 w-8 text-[#101828]" />;
}

const STATUS_BADGE_STYLES: Record<PlatformAvailability, string> = {
  available: 'border-emerald-200 bg-emerald-50 text-rx-success',
  preview: 'border-[#DBEAFE] bg-[#EFF6FF] text-rx-blue',
  pending: 'border-slate-200 bg-slate-50 text-slate-600',
  coming_soon: 'border-slate-200 bg-slate-50 text-slate-600',
};

const STATUS_LABELS: Record<PlatformAvailability, string> = {
  available: 'Available',
  preview: 'Preview',
  pending: 'Build Pending',
  coming_soon: 'Coming Soon',
};

interface PlatformDownloadCardProps {
  platform: PlatformDownload;
  isRecommended: boolean;
  recommendedLabel?: string;
  appVersion: string;
}

export function PlatformDownloadCard({
  platform,
  isRecommended,
  recommendedLabel = 'Recommended',
  appVersion,
}: PlatformDownloadCardProps) {
  const isLinux = platform.os === 'linux';
  const allOptions = [platform.primaryOption, ...platform.secondaryOptions];
  const [linuxChoiceId, setLinuxChoiceId] = useState<string>(platform.primaryOption.id);
  const [linuxMenuOpen, setLinuxMenuOpen] = useState(false);
  const linuxMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!linuxMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (linuxMenuRef.current && !linuxMenuRef.current.contains(e.target as Node)) {
        setLinuxMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLinuxMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [linuxMenuOpen]);

  const activeOption = isLinux
    ? (allOptions.find((opt) => opt.id === linuxChoiceId) ?? platform.primaryOption)
    : platform.primaryOption;

  const secondaryOption = !isLinux ? platform.secondaryOptions[0] : undefined;
  const statusLabel = platform.badge || STATUS_LABELS[platform.availability];
  const statusClass = STATUS_BADGE_STYLES[platform.availability];
  const isDownloadable =
    (platform.availability === 'available' || platform.availability === 'preview') &&
    Boolean(activeOption.url);

  return (
    <Tilt3DCard
      as="article"
      maxTilt={6}
      disabled={isLinux && linuxMenuOpen}
      className={`relative flex h-full flex-col justify-between rounded-xl border bg-white px-4 pb-4 pt-3.5 text-center shadow-[0_8px_24px_-12px_rgba(16,24,40,0.12)] hover:shadow-[0_18px_36px_-14px_rgba(21,94,239,0.22)] ${
        isRecommended ? 'border-[#93C5FD]' : 'border-[#DCEAFE]'
      }`}
    >
      <div className="relative z-10 flex flex-1 flex-col">
        {/* Status & Recommended badges row */}
        <div className="flex min-h-[22px] flex-wrap items-center justify-center gap-1.5">
          <span
            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${statusClass}`}
          >
            {statusLabel}
          </span>
          {isRecommended ? (
            <span className="inline-flex items-center rounded-md bg-rx-blue px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">
              {recommendedLabel}
            </span>
          ) : null}
        </div>

        <div className="mt-3 flex justify-center drop-shadow-sm">
          <PlatformBareIcon os={platform.os} />
        </div>
        <h3 className="mt-2.5 text-[16px] font-bold text-rx-navy">{platform.name}</h3>
        <p className="mt-0.5 text-[11px] leading-snug text-rx-muted">{platform.subtitle}</p>
      </div>

      <div className="relative z-20 mt-4">
        {!isDownloadable ? (
          <div className="inline-flex w-full items-center justify-center rounded-lg border border-dashed border-rx-border bg-rx-section px-3 py-2 text-[12px] font-semibold text-rx-muted">
            {statusLabel}
          </div>
        ) : isLinux ? (
          <div ref={linuxMenuRef} className="relative">
            <div className="flex w-full overflow-hidden rounded-lg border border-rx-border bg-white shadow-sm transition hover:border-[#93C5FD]">
              <a
                href={activeOption.url ?? '/download'}
                download
                className="inline-flex flex-1 items-center justify-center gap-1.5 px-2.5 py-2 text-[12px] font-semibold text-rx-navy hover:bg-rx-blue-light hover:text-rx-blue"
              >
                <DownloadIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{activeOption.shortLabel}</span>
              </a>
              <button
                type="button"
                aria-label="Choose Linux installer format"
                aria-expanded={linuxMenuOpen}
                aria-haspopup="menu"
                onClick={() => setLinuxMenuOpen((v) => !v)}
                className="inline-flex items-center justify-center border-l border-rx-border px-2 text-rx-muted hover:bg-rx-section hover:text-rx-navy"
              >
                <ChevronDownIcon
                  className={`h-3.5 w-3.5 transition-transform ${
                    linuxMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {linuxMenuOpen ? (
              <div
                role="menu"
                aria-label="Linux package formats"
                className="absolute left-0 right-0 top-full z-40 mt-1.5 rounded-lg border border-rx-border bg-white p-1 text-left shadow-rx-card-hover"
              >
                {allOptions.map((opt) => {
                  const selected = opt.id === activeOption.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setLinuxChoiceId(opt.id);
                        setLinuxMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-[11px] font-medium ${
                        selected
                          ? 'bg-rx-blue-light text-rx-blue'
                          : 'text-rx-navy hover:bg-rx-section'
                      }`}
                    >
                      <span>{opt.format}</span>
                      <span className="text-[10px] text-rx-muted">{opt.sizeLabel}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : (
          <a
            href={activeOption.url ?? '/download'}
            download
            className={`inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold transition ${
              isRecommended
                ? 'rx-btn-3d bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                : 'border border-rx-border bg-white text-rx-navy shadow-sm hover:-translate-y-0.5 hover:border-[#93C5FD] hover:bg-rx-blue-light hover:text-rx-blue'
            }`}
          >
            <DownloadIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{activeOption.shortLabel}</span>
          </a>
        )}

        <p className="mt-2 text-[10.5px] text-rx-muted">
          v{appVersion} · {activeOption.sizeLabel} · {platform.architecture}
        </p>

        {secondaryOption?.url ? (
          <p className="mt-1 text-[10.5px] text-rx-muted">
            or{' '}
            <a
              href={secondaryOption.url}
              download
              className="font-medium text-rx-blue hover:underline"
            >
              {secondaryOption.shortLabel}
            </a>
          </p>
        ) : isLinux ? (
          <p className="mt-1 text-[10.5px] text-rx-muted">.deb · .rpm · .AppImage</p>
        ) : null}
      </div>
    </Tilt3DCard>
  );
}
