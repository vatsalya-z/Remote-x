import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'RemoteX Customer Dashboard',
  description: 'Manage RemoteX devices, sessions, address book, billing, and account security.',
};

const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/devices', label: 'Devices' },
  { href: '/sessions', label: 'Sessions' },
  { href: '/address-book', label: 'Address Book' },
  { href: '/billing', label: 'Billing' },
  { href: '/developers', label: 'Developers' },
  { href: '/account', label: 'Account' },
  { href: '/security', label: 'Security' },
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <div className="flex min-h-screen flex-col md:flex-row">
          <aside className="w-full border-b border-slate-200 bg-white p-5 md:w-60 md:border-b-0 md:border-r">
            <div className="mb-6">
              <p className="font-bold text-slate-900">RemoteX Portal</p>
              <p className="text-xs text-slate-500">Customer Dashboard</p>
            </div>
            <nav className="space-y-1 text-sm">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="block rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          </aside>
          <main className="flex-1 p-6 md:p-10">{children}</main>
        </div>
      </body>
    </html>
  );
}
