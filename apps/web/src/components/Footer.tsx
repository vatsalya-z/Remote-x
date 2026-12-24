import Link from 'next/link';
import { BrandMark } from './BrandMark';

const FOOTER_COLUMNS = [
  {
    heading: 'Product',
    links: [
      { label: 'Features', href: '/features' },
      { label: 'Download', href: '/download' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'Roadmap', href: '/blog' },
    ],
  },
  {
    heading: 'Solutions',
    links: [
      { label: 'For Individuals', href: '/#use-case-personal' },
      { label: 'For Teams', href: '/#use-case-teams' },
      { label: 'For IT Support', href: '/#use-case-it-support' },
      { label: 'For Business', href: '/#use-case-business' },
    ],
  },
  {
    heading: 'Resources',
    links: [
      { label: 'Documentation', href: '/docs' },
      { label: 'Security Architecture', href: '/security' },
      { label: 'Engineering Updates', href: '/blog' },
      { label: 'Blog', href: '/blog' },
    ],
  },
  {
    heading: 'Company',
    links: [
      { label: 'About', href: '/how-it-works' },
      { label: 'Contact', href: '/contact' },
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Terms of Service', href: '/terms' },
    ],
  },
];

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-[#E6ECF5] bg-white">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <BrandMark size="sm" />
            <p className="mt-3 max-w-[260px] text-[12.5px] leading-relaxed text-rx-body">
              Cross-platform remote desktop software designed around native performance, secure
              connections, and user-controlled permissions.
            </p>
            <div className="mt-4 flex items-center gap-3">
              <a
                href="https://github.com/vatsalya-z/Remote-x"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="RemoteX on GitHub"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-rx-body transition hover:bg-rx-blue-light hover:text-rx-blue"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4" aria-hidden="true">
                  <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-.88-.01-1.72-2.78.62-3.37-1.38-3.37-1.38-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.04 1.03-2.76-.1-.26-.45-1.3.1-2.71 0 0 .84-.28 2.75 1.05A9.3 9.3 0 0112 6.8c.85 0 1.71.12 2.51.35 1.91-1.33 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.64 1.03 2.76 0 3.94-2.34 4.81-4.57 5.06.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .27.18.6.69.49A10.22 10.22 0 0022 12.23C22 6.58 17.52 2 12 2z" />
                </svg>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:col-span-8">
            {FOOTER_COLUMNS.map((col) => (
              <div key={col.heading}>
                <h2 className="text-[12.5px] font-bold text-rx-navy">{col.heading}</h2>
                <ul className="mt-2.5 space-y-2">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <Link
                        href={link.href}
                        className="text-[12.5px] text-rx-body transition-colors hover:text-rx-blue"
                      >
                        {link.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-3 border-t border-[#E6ECF5] pt-6 sm:flex-row sm:items-center">
          <p className="text-[11.5px] text-rx-muted">&copy; {year} RemoteX. All rights reserved.</p>
          <span
            aria-label="Current language: English"
            className="inline-flex items-center gap-1.5 rounded-md border border-rx-border bg-white px-2.5 py-1 text-[11.5px] font-medium text-rx-body"
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.6}
              className="h-3.5 w-3.5 text-rx-muted"
              aria-hidden="true"
            >
              <circle cx="10" cy="10" r="7.5" />
              <path d="M2.5 10h15M10 2.5c2.1 2.2 3.2 4.8 3.2 7.5S12.1 15.3 10 17.5C7.9 15.3 6.8 12.7 6.8 10S7.9 4.7 10 2.5z" />
            </svg>
            <span>English (EN)</span>
          </span>
        </div>
      </div>
    </footer>
  );
}
