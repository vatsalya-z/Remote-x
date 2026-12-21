'use client';

import { useEffect, useState } from 'react';
import {
  APP_VERSION,
  detectClientOs,
  getDownloadCatalog,
  getReleasesPageUrl,
  type ClientOs,
  type PlatformDownload,
} from '../lib/downloads';

const BADGE_CLASS: Record<PlatformDownload['badgeTone'], string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  warn: 'border-amber-200 bg-amber-50 text-amber-800',
  info: 'border-blue-200 bg-blue-50 text-blue-800',
};

export function DownloadPortalClient() {
  const [clientOs, setClientOs] = useState<ClientOs>('unknown');
  const catalog = getDownloadCatalog();
  const releasesUrl = getReleasesPageUrl();
  const anyPublished = catalog.some((p) => p.primaryOption.url !== null);

  useEffect(() => {
    setClientOs(detectClientOs());
  }, []);

  const recommended =
    catalog.find((p) => p.os === clientOs) ??
    catalog.find((p) => p.os === 'windows') ??
    catalog[0]!;

  return (
    <div className="space-y-10">
      {/* Smart OS Auto-Detected Hero Download Card */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-8 text-white shadow-lg">
        <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-cyan-200">
              {clientOs === 'unknown'
                ? 'Cross-Platform Installers'
                : `Detected OS: ${recommended.name}`}
              <span>•</span>
              <span>v{APP_VERSION}</span>
            </span>
            <h2 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
              Download RemoteX for {recommended.name}
            </h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-300">
              {recommended.subtitle} — {recommended.primaryOption.format}. Native installers are
              built per OS in GitHub Actions with SHA-256 verification checksums.
            </p>
          </div>

          <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
            {recommended.primaryOption.url ? (
              <a
                href={recommended.primaryOption.url}
                download
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-400 px-6 py-3.5 text-sm font-bold text-slate-950 shadow-md transition hover:brightness-110"
              >
                {recommended.primaryOption.label}
              </a>
            ) : (
              <a
                href={releasesUrl ?? '#publish-installers'}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-sm font-bold text-slate-950 shadow-md transition hover:bg-slate-100"
              >
                {releasesUrl ? 'Open GitHub Releases' : 'Setup Release Build'}
              </a>
            )}
            <span className="text-xs text-slate-400">
              {recommended.primaryOption.url
                ? recommended.primaryOption.fileName
                : 'Release URL not configured yet — see instructions below'}
            </span>
          </div>
        </div>
      </section>

      {!anyPublished ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900">
          <strong>Pre-release notice:</strong> Direct download URLs are not configured in this
          environment yet (so no broken 404 buttons are shown). Set{' '}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
            NEXT_PUBLIC_RELEASE_BASE_URL
          </code>{' '}
          to your GitHub Releases{' '}
          <code className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-xs">
            .../releases/latest/download
          </code>{' '}
          or CDN URL after running the cross-platform release workflow.
        </div>
      ) : null}

      {/* All Platforms Grid */}
      <section>
        <h3 className="text-lg font-semibold text-slate-900">All Supported Platforms</h3>
        <div className="mt-4 grid gap-6 md:grid-cols-3">
          {catalog.map((platform) => {
            const isDetected = clientOs === platform.os;
            return (
              <article
                key={platform.os}
                className={`flex flex-col justify-between rounded-xl border bg-white p-6 shadow-sm ${
                  isDetected ? 'border-indigo-500 ring-1 ring-indigo-500/30' : 'border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-lg font-semibold text-slate-900">{platform.name}</h4>
                    {isDetected ? (
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                        Your OS
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs text-slate-500">{platform.subtitle}</p>
                  <span
                    className={`mt-3 inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      BADGE_CLASS[platform.badgeTone]
                    }`}
                  >
                    {platform.badge}
                  </span>
                  <p className="mt-3 text-sm leading-relaxed text-slate-600">{platform.notes}</p>
                </div>

                <div className="mt-5 space-y-2 border-t border-slate-100 pt-4">
                  {platform.primaryOption.url ? (
                    <a
                      href={platform.primaryOption.url}
                      download
                      className="flex w-full items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                    >
                      {platform.primaryOption.label}
                    </a>
                  ) : (
                    <span className="flex w-full items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-medium text-slate-500">
                      {platform.primaryOption.format} (Build Pending)
                    </span>
                  )}

                  {platform.secondaryOptions.map((opt) =>
                    opt.url ? (
                      <a
                        key={opt.id}
                        href={opt.url}
                        download
                        className="flex w-full items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
                      >
                        {opt.label}
                      </a>
                    ) : (
                      <div key={opt.id} className="text-center text-xs text-slate-400">
                        {opt.label}: {opt.fileName}
                      </div>
                    ),
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Honest Windows & Release Build Instructions */}
      <section
        id="publish-installers"
        className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h3 className="text-lg font-semibold text-slate-900">
          How to Build &amp; Publish Live Installers (Windows, macOS, Linux)
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          A macOS <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">.zip</code>{' '}
          containing{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">.app</code> only runs
          on macOS. Windows requires a native{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">.exe</code> or{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-xs">.msi</code> built on
          Windows.
        </p>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Option A: GitHub Actions (All 3 OS at once)
            </h4>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs text-slate-700">
              <li>Push this repository to GitHub.</li>
              <li>
                Tag a release (e.g. <code className="font-mono">git tag v{APP_VERSION}</code> &amp;{' '}
                <code className="font-mono">git push --tags</code>) or run{' '}
                <strong>Actions → RemoteX Cross-Platform Release</strong>.
              </li>
              <li>
                Set <code className="font-mono">NEXT_PUBLIC_RELEASE_BASE_URL</code> to{' '}
                <code className="font-mono">
                  https://github.com/&lt;owner&gt;/&lt;repo&gt;/releases/latest/download
                </code>{' '}
                and redeploy this website — every OS download button activates automatically.
              </li>
            </ol>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <h4 className="text-sm font-semibold text-slate-900">
              Option B: Build Directly on Windows 10/11
            </h4>
            <p className="mt-1 text-xs text-slate-600">
              Install Node.js 22, pnpm, Rust (MSVC), and Visual Studio C++ Build Tools, then run:
            </p>
            <pre className="mt-2 overflow-x-auto rounded-md bg-slate-900 p-3 font-mono text-xs text-slate-100">
              {`pnpm install
pnpm --filter @remotex/desktop exec tauri build`}
            </pre>
            <p className="mt-2 text-xs text-slate-600">
              Output:{' '}
              <code className="font-mono">
                target\release\bundle\nsis\RemoteX_{APP_VERSION}_x64-setup.exe
              </code>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
