import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Documentation',
  description: 'RemoteX deployment, security, and OS permission setup guides.',
};

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-4xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">Engineering &amp; User Documentation</h1>
      <p className="mt-3 text-slate-600">
        Comprehensive architecture, OS permission onboarding (Windows UIPI, macOS TCC, Linux XDG
        Portals), Coturn relay configuration, and verification reports live in the repository{' '}
        <code>docs/</code> directory.
      </p>
    </div>
  );
}
