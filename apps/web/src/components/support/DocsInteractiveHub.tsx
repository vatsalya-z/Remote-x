'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { Reveal3D } from '../Reveal3D';
import { Tilt3DCard } from '../Tilt3DCard';

type DocCategory = 'all' | 'getting-started' | 'os-permissions' | 'architecture' | 'self-hosting';

interface DocCardItem {
  id: string;
  category: Exclude<DocCategory, 'all'>;
  badge: string;
  title: string;
  description: string;
  href: string;
  external?: boolean;
  icon: string;
  iconAlt: string;
}

const DOC_CATEGORIES: { id: DocCategory; label: string }[] = [
  { id: 'all', label: 'All Guides' },
  { id: 'getting-started', label: 'Getting Started' },
  { id: 'os-permissions', label: 'OS Permissions' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'self-hosting', label: 'Self-Hosting' },
];

const DOC_CARDS: DocCardItem[] = [
  {
    id: 'quickstart',
    category: 'getting-started',
    badge: 'Getting Started',
    title: 'Download & First Session',
    description:
      'Install RemoteX v0.1.0, share your 9-digit Device ID, and approve your first encrypted peer-to-peer connection.',
    href: '/download',
    icon: '/images/icon-3d-monitor.webp',
    iconAlt: '3D glossy desktop monitor icon',
  },
  {
    id: 'macos-tcc',
    category: 'os-permissions',
    badge: 'OS Permissions',
    title: 'macOS TCC Permissions',
    description:
      'Configure ScreenCaptureKit Screen Recording and CGEventPost Accessibility access cleanly inside System Settings.',
    href: '/how-it-works',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D crystal security shield icon',
  },
  {
    id: 'windows-uipi',
    category: 'os-permissions',
    badge: 'OS Permissions',
    title: 'Windows UIPI & DPAPI Setup',
    description:
      'How RemoteX runs DXGI Desktop Duplication, Media Foundation H.264, and per-user DPAPI credential protection on Windows 10/11.',
    href: '/how-it-works',
    icon: '/images/icon-3d-gear.webp',
    iconAlt: '3D sapphire precision gear icon',
  },
  {
    id: 'linux-wayland',
    category: 'os-permissions',
    badge: 'Preview',
    title: 'Linux Wayland & X11 Guide',
    description:
      'Setting up PipeWire, XDG Desktop Portal prompts, and x11rb capture on Ubuntu, Debian, and Fedora preview builds.',
    href: 'https://github.com/vatsalya-z/Remote-x/tree/main/docs',
    external: true,
    icon: '/images/icon-3d-monitors.webp',
    iconAlt: '3D dual monitors icon',
  },
  {
    id: 'architecture',
    category: 'architecture',
    badge: 'Architecture',
    title: 'Signed SDP & Signaling Model',
    description:
      'Technical breakdown of Ed25519 proof-of-possession, replay nonces, DTLS fingerprint signing, and metadata-only Redis presence.',
    href: '/security',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D performance microchip icon',
  },
  {
    id: 'coturn',
    category: 'self-hosting',
    badge: 'Self-Hosting',
    title: 'Coturn Relay & Checksum Verification',
    description:
      'Deploy hardened ephemeral HMAC TURN relays with SSRF IP filtering and verify published v0.1.0 SHA-256 digests.',
    href: '/download#checksums',
    icon: '/images/features-rx-chip.webp',
    iconAlt: '3D layered RemoteX RX chip icon',
  },
];

const CLI_SNIPPETS = [
  {
    id: 'mac-sha',
    label: 'macOS — Verify Universal DMG SHA-256',
    command: 'shasum -a 256 RemoteX-macOS-Universal.dmg',
  },
  {
    id: 'win-sha',
    label: 'Windows PowerShell — Verify EXE SHA-256',
    command: 'Get-FileHash RemoteX_0.1.0_x64-setup.exe -Algorithm SHA256',
  },
  {
    id: 'linux-sha',
    label: 'Linux — Verify DEB SHA-256',
    command: 'sha256sum RemoteX_0.1.0_amd64.deb',
  },
];

export function DocsInteractiveHub() {
  const [activeCategory, setActiveCategory] = useState<DocCategory>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const visibleCards =
    activeCategory === 'all'
      ? DOC_CARDS
      : DOC_CARDS.filter((card) => card.category === activeCategory);

  const copyCommand = async (id: string, command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  };

  return (
    <>
      <section aria-labelledby="docs-hub-heading" className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 id="docs-hub-heading" className="sr-only">
            Documentation Guides
          </h2>

          <div
            role="tablist"
            aria-label="Filter documentation guides"
            className="rx-no-scrollbar flex items-center justify-start gap-2.5 overflow-x-auto py-2 sm:justify-center"
          >
            {DOC_CATEGORIES.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveCategory(cat.id)}
                  className={`inline-flex shrink-0 items-center rounded-full border px-4 py-2 text-[13px] font-semibold transition-all duration-200 ${
                    active
                      ? 'rx-btn-3d border-[#1D4ED8] bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                      : 'border-[#DCE6F8] bg-white/90 text-rx-navy shadow-sm hover:-translate-y-0.5 hover:border-[#93C5FD]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <div className="mt-8 grid items-stretch gap-5 md:grid-cols-2 lg:grid-cols-3">
            {visibleCards.map((card, idx) => {
              const inner = (
                <div className="relative z-10 flex h-full flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                        card.badge === 'Preview'
                          ? 'border-[#BFDBFE] bg-[#EFF6FF] text-rx-blue'
                          : 'border-[#DCE6F8] bg-white text-rx-blue'
                      }`}
                    >
                      {card.badge}
                    </span>
                    <Image
                      src={card.icon}
                      alt={card.iconAlt}
                      width={52}
                      height={52}
                      unoptimized
                      className="h-12 w-12 select-none object-contain drop-shadow-[0_8px_16px_rgba(21,94,239,0.2)]"
                    />
                  </div>
                  <h3 className="mt-3 text-[17.5px] font-bold text-rx-navy transition-colors group-hover:text-rx-blue">
                    {card.title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-rx-body">
                    {card.description}
                  </p>
                  <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-[12.5px] font-semibold text-rx-blue">
                    <span>{card.external ? 'Open in GitHub docs/' : 'Read Guide'}</span>
                    <span aria-hidden="true">{card.external ? '↗' : '→'}</span>
                  </span>
                </div>
              );

              return (
                <Reveal3D key={card.id} delayMs={idx * 60} className="h-full">
                  <Tilt3DCard
                    as="article"
                    maxTilt={4.5}
                    className="rx-neo-glass-card group flex h-full flex-col rounded-2xl p-6"
                  >
                    {card.external ? (
                      <a
                        href={card.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex h-full flex-col"
                      >
                        {inner}
                      </a>
                    ) : (
                      <Link href={card.href} className="flex h-full flex-col">
                        {inner}
                      </Link>
                    )}
                  </Tilt3DCard>
                </Reveal3D>
              );
            })}
          </div>
        </div>
      </section>

      {/* Copyable Verification Commands */}
      <section
        aria-labelledby="cli-verify-heading"
        className="bg-gradient-to-b from-[#F5F8FF]/70 to-white pb-16 pt-12"
      >
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="text-center">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
              CLI Reference
            </span>
            <h2
              id="cli-verify-heading"
              className="mt-3 text-balance text-[26px] font-bold tracking-tight text-rx-navy sm:text-[32px]"
            >
              Quick installer verification commands.
            </h2>
          </div>

          <div className="mt-8 space-y-3">
            {CLI_SNIPPETS.map((snippet) => (
              <div
                key={snippet.id}
                className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-[#DCE6F8] bg-[#0F172A] px-5 py-4 text-white shadow-sm sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-sky-300">
                    {snippet.label}
                  </p>
                  <code className="mt-1 block break-all font-mono text-[12.5px] text-slate-100">
                    {snippet.command}
                  </code>
                </div>
                <button
                  type="button"
                  onClick={() => copyCommand(snippet.id, snippet.command)}
                  className="shrink-0 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-[11.5px] font-semibold text-white transition hover:bg-white/20"
                >
                  {copiedId === snippet.id ? 'Copied' : 'Copy'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
