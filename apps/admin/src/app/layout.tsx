import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'RemoteX Internal Admin',
  description: 'Restricted operations, relay health, abuse governance, and audit log viewer.',
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-100 text-slate-900">
        <div className="flex min-h-screen flex-col md:flex-row">
          <aside className="w-full border-b border-slate-200 bg-slate-900 p-5 text-slate-100 md:w-60 md:border-b-0">
            <p className="font-bold">RemoteX Operations</p>
            <p className="text-xs text-slate-400">MFA + Operator Allowlist</p>
            <nav className="mt-6 space-y-1 text-sm">
              {[
                ['/', 'System Overview'],
                ['/devices', 'Device Revocation'],
                ['/billing', 'Subscriptions'],
                ['/abuse', 'Abuse Queue'],
                ['/audit', 'Audit Ledger'],
              ].map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className="block rounded-lg px-3 py-2 text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  {label}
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
