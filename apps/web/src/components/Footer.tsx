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
