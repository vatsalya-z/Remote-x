import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Contact the RemoteX engineering and security team.',
};

export default function ContactPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">Contact &amp; Security Disclosure</h1>
      <p className="mt-3 text-slate-600">
        For commercial licensing, operator onboarding, or responsible security vulnerability
        disclosures, contact <code>security@remotex.io</code> or <code>support@remotex.io</code>.
      </p>
    </div>
  );
}
