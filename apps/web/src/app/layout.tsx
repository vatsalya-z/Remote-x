import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://remotex.io'),
  title: {
    default: 'RemoteX — Secure Cross-Platform Remote Desktop & Support',
    template: '%s | RemoteX',
  },
  description:
    'Independent cross-platform remote desktop software built on Rust, Tauri 2, WebRTC DTLS-SRTP, and Ed25519 peer verification for Windows, macOS, and Linux.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'RemoteX — Secure Cross-Platform Remote Desktop',
    description:
      'Peer-to-peer WebRTC remote support with explicit host approval, Ed25519 device identity, and native OS capture pipelines.',
    url: 'https://remotex.io',
    siteName: 'RemoteX',
    type: 'website',
  },
};

const NAV_LINKS = [
  { href: '/features', label: 'Features' },
  { href: '/how-it-works', label: 'How It Works' },
  { href: '/security', label: 'Security' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/download', label: 'Download' },
  { href: '/docs', label: 'Docs' },
  { href: '/blog', label: 'Blog' },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen flex flex-col bg-slate-50 text-slate-900 antialiased">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
            <Link
              href="/"
              className="flex items-center gap-2 font-bold tracking-tight text-slate-900"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-semibold text-white">
                RX
              </span>
              <span>RemoteX</span>
            </Link>
            <nav
              aria-label="Main navigation"
              className="hidden gap-6 text-sm font-medium text-slate-600 md:flex"
            >
              {NAV_LINKS.map((item) => (
                <Link key={item.href} href={item.href} className="hover:text-slate-900">
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="flex items-center gap-3">
              <Link
                href="/download"
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                Download
              </Link>
            </div>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 md:grid-cols-4">
            <div>
              <p className="font-bold text-slate-900">RemoteX</p>
              <p className="mt-2 text-sm text-slate-600">
                Cross-platform remote desktop &amp; IT support built on Rust, WebRTC, and OS-native
                permission models.
              </p>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">Product</p>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                <li>
                  <Link href="/features">Features</Link>
                </li>
                <li>
                  <Link href="/how-it-works">How It Works</Link>
                </li>
                <li>
                  <Link href="/pricing">Pricing</Link>
                </li>
                <li>
                  <Link href="/download">Downloads</Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">Trust &amp; Docs</p>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                <li>
                  <Link href="/security">Security Architecture</Link>
                </li>
                <li>
                  <Link href="/docs">Documentation</Link>
                </li>
                <li>
                  <Link href="/blog">Engineering Updates</Link>
                </li>
                <li>
                  <Link href="/contact">Contact</Link>
                </li>
              </ul>
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">Legal</p>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                <li>
                  <Link href="/privacy">Privacy Policy</Link>
                </li>
                <li>
                  <Link href="/terms">Terms of Service</Link>
                </li>
              </ul>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
