'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { Reveal3D } from '../Reveal3D';
import { Tilt3DCard } from '../Tilt3DCard';

type UpdateCategory = 'all' | 'architecture' | 'performance' | 'releases';

interface UpdatePost {
  id: string;
  date: string;
  category: Exclude<UpdateCategory, 'all'>;
  categoryLabel: string;
  title: string;
  summary: string;
  href: string;
  icon: string;
  iconAlt: string;
  featured?: boolean;
}

const CATEGORIES: { id: UpdateCategory; label: string }[] = [
  { id: 'all', label: 'All Updates' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'performance', label: 'Performance' },
  { id: 'releases', label: 'Releases' },
];

const POSTS: UpdatePost[] = [
  {
    id: 'videotoolbox-ed25519',
    date: 'December 2026',
    category: 'architecture',
    categoryLabel: 'Architecture',
    title: 'Validating VideoToolbox H.264 & Ed25519 SDP Binding Before Feature Freeze',
    summary:
      'How empirical Phase 1 benchmarks across Apple M1 VideoToolbox, WKWebView WebGL2 shaders, and Rust WebRTC stacks shaped our production transport and security choices.',
    href: '/security',
    icon: '/images/icon-3d-shield.webp',
    iconAlt: '3D crystal security shield icon',
    featured: true,
  },
  {
    id: 'v010-release',
    date: 'December 2026',
    category: 'releases',
    categoryLabel: 'Releases',
    title: 'RemoteX v0.1.0 Installers Published with SHA-256 Checksums',
    summary:
      'Native macOS Apple Silicon (.dmg, .zip), Windows x64 (.exe, .msi), and Linux preview (.deb, .rpm, .AppImage) packages are live on GitHub Releases with exact integrity digests.',
    href: '/download#checksums',
    icon: '/images/icon-3d-folder.webp',
    iconAlt: '3D crystal file folder icon',
  },
  {
    id: 'low-latency-pipeline',
    date: 'December 2026',
    category: 'performance',
    categoryLabel: 'Performance',
    title: 'Low-Latency 1080p Pipeline: RTP FU-A Checks & AIMD Congestion Pacing',
    summary:
      'Eliminating decode glitches via strict RTP sequence-gap checks, IDR recovery signaling, adaptive bitrate pacing, and Windows Media Foundation VBV caps.',
    href: '/features',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D performance microchip icon',
  },
  {
    id: 'signaling-separation',
    date: 'December 2026',
    category: 'architecture',
    categoryLabel: 'Architecture',
    title: 'Why Our Control Plane Never Touches Screen Pixels',
    summary:
      'Separating Redis-backed WSS signaling metadata from direct peer-to-peer WebRTC DTLS-SRTP media ensures zero server-side screen retention.',
    href: '/how-it-works',
    icon: '/images/features-rx-chip.webp',
    iconAlt: '3D layered RemoteX RX chip icon',
  },
];

const ROADMAP = [
  {
    status: 'Available',
    tone: 'emerald' as const,
    title: 'v0.1.0 Desktop Core',
    items:
      'macOS Universal (Apple Silicon & Intel, 10.15+) & Windows x64 installers, Ed25519 identity, signed DTLS-SRTP P2P.',
  },
  {
    status: 'Preview',
    tone: 'blue' as const,
    title: 'Multi-Monitor & Linux',
    items: 'Multi-display coordinate switching and Ubuntu/Debian/Fedora preview builds.',
  },
  {
    status: 'Coming Soon',
    tone: 'slate' as const,
    title: 'File Transfer & Clipboard',
    items: 'Integrity-verified file transfer and cross-platform native clipboard synchronization.',
  },
];

export function BlogUpdatesClient() {
  const [active, setActive] = useState<UpdateCategory>('all');
  const visible = active === 'all' ? POSTS : POSTS.filter((p) => p.category === active);

  return (
    <>
      <section aria-labelledby="updates-heading" className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <h2 id="updates-heading" className="sr-only">
            Engineering Updates
          </h2>

          <div
            role="tablist"
            aria-label="Filter engineering updates"
            className="rx-no-scrollbar flex items-center justify-start gap-2.5 overflow-x-auto py-2 sm:justify-center"
          >
            {CATEGORIES.map((cat) => {
              const isSelected = active === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActive(cat.id)}
                  className={`inline-flex shrink-0 items-center rounded-full border px-4 py-2 text-[13px] font-semibold transition-all duration-200 ${
                    isSelected
                      ? 'rx-btn-3d border-[#1D4ED8] bg-gradient-to-b from-[#2563EB] to-rx-blue text-white'
                      : 'border-[#DCE6F8] bg-white/90 text-rx-navy shadow-sm hover:-translate-y-0.5 hover:border-[#93C5FD]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-2">
            {visible.map((post, idx) => (
              <Reveal3D key={post.id} delayMs={idx * 70} className="h-full">
                <Tilt3DCard
                  as="article"
                  maxTilt={4.5}
                  className={`group flex h-full flex-col rounded-2xl p-6 sm:p-7 ${
                    post.featured
                      ? 'border border-[#60A5FA] bg-gradient-to-b from-white via-[#F5F9FF] to-[#EDF4FF] shadow-[0_20px_46px_-22px_rgba(21,94,239,0.34)]'
                      : 'rx-neo-glass-card'
                  }`}
                >
                  <Link href={post.href} className="relative z-10 flex h-full flex-col">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-semibold">
                        <span className="rounded-full border border-[#BFDBFE] bg-white px-2.5 py-0.5 text-rx-blue">
                          {post.categoryLabel}
                        </span>
                        <span className="text-rx-muted">{post.date}</span>
                      </div>
                      <Image
                        src={post.icon}
                        alt={post.iconAlt}
                        width={52}
                        height={52}
                        unoptimized
                        className="h-12 w-12 shrink-0 select-none object-contain drop-shadow-[0_10px_18px_rgba(21,94,239,0.22)]"
                      />
                    </div>

                    <h3 className="mt-3 text-[19px] font-bold leading-snug text-rx-navy transition-colors group-hover:text-rx-blue">
                      {post.title}
                    </h3>
                    <p className="mt-2.5 text-[13.5px] leading-relaxed text-rx-body">
                      {post.summary}
                    </p>
                    <span className="mt-auto inline-flex items-center gap-1.5 pt-5 text-[13px] font-semibold text-rx-blue">
                      <span>Explore details</span>
                      <span aria-hidden="true">&rarr;</span>
                    </span>
                  </Link>
                </Tilt3DCard>
              </Reveal3D>
            ))}
          </div>
        </div>
      </section>

      {/* Transparent Roadmap */}
      <section
        aria-labelledby="roadmap-heading"
        className="bg-gradient-to-b from-[#F5F8FF]/70 to-white pb-16 pt-12"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-white px-3 py-1 text-[11px] font-semibold text-rx-blue shadow-sm">
              Transparent Roadmap
            </span>
            <h2
              id="roadmap-heading"
              className="mt-3 text-balance text-[26px] font-bold tracking-tight text-rx-navy sm:text-[32px]"
            >
              Where RemoteX is today &mdash; and what comes next.
            </h2>
          </div>

          <div className="mt-8 grid gap-5 md:grid-cols-3">
            {ROADMAP.map((stage) => (
              <div key={stage.title} className="rx-neo-glass-card flex flex-col rounded-2xl p-6">
                <span
                  className={`inline-flex w-fit rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                    stage.tone === 'emerald'
                      ? 'border-emerald-200 bg-emerald-50 text-rx-success'
                      : stage.tone === 'blue'
                        ? 'border-[#BFDBFE] bg-[#EFF6FF] text-rx-blue'
                        : 'border-[#CBD5E1] bg-[#EEF2F6] text-rx-body'
                  }`}
                >
                  {stage.status}
                </span>
                <h3 className="mt-3 text-[17px] font-bold text-rx-navy">{stage.title}</h3>
                <p className="mt-1.5 text-[13px] leading-relaxed text-rx-body">{stage.items}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
