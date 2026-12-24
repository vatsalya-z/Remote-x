import type { Metadata } from 'next';
import Link from 'next/link';
import { SupportPageHero } from '../../components/support/SupportPageHero';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Privacy Policy | Zero Screen Retention',
  },
  description:
    'RemoteX data minimization and zero-screen-retention privacy policy covering account auth, public keys, and metadata-only connection logs.',
  alternates: { canonical: '/privacy' },
  openGraph: {
    title: 'RemoteX Privacy Policy | Zero Screen Retention',
    description: 'RemoteX data minimization and zero-screen-retention privacy policy.',
    url: 'https://remotex.io/privacy',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Privacy Policy | Zero Screen Retention',
    description: 'How RemoteX minimizes data and never stores screen video or keystrokes.',
  },
};

const SECTIONS = [
  {
    id: 'summary',
    title: '1. Zero-Screen-Retention Commitment',
    body: 'RemoteX is architected so backend servers never inspect, record, or store desktop video frames, keystrokes, clipboard text, or file transfer bytes. Remote media travels directly peer-to-peer over DTLS-SRTP whenever network conditions allow, or encrypted end-to-end through a TURN relay when firewalls block direct UDP.',
  },
  {
    id: 'data-processed',
    title: '2. Data Processed by RemoteX',
    body: 'To operate device discovery and session setup, RemoteX processes account authentication credentials via Supabase Auth, Ed25519 device public keys (never private keys), ephemeral online presence markers in Redis, and metadata-only connection logs required for security and troubleshooting.',
  },
  {
    id: 'local-keys',
    title: '3. Local Keys & OS Credential Vaults',
    body: 'Private Ed25519 device keys remain exclusively inside the operating system’s native credential store (Apple Keychain, Windows DPAPI, or Linux Secret Service). RemoteX does not transmit private keys to backend APIs.',
  },
  {
    id: 'os-permissions',
    title: '4. OS-Native Privacy Prompts',
    body: 'RemoteX respects platform security boundaries including macOS TCC (Screen Recording & Accessibility), Windows UAC/UIPI, and Linux XDG Desktop Portals. You may revoke permissions or disconnect active sessions at any moment.',
  },
  {
    id: 'audit-logs',
    title: '5. Audit Logs & Tenant Isolation',
    body: 'Account and organization metadata are isolated with PostgreSQL Row-Level Security (RLS). Immutable database triggers enforce append-only audit logs recording connection metadata only — never screen images or input content.',
  },
  {
    id: 'contact',
    title: '6. Privacy Questions & Requests',
    body: 'For privacy questions, data-access requests, or account deletion inquiries, email support@remotex.io or security@remotex.io.',
  },
];

export default function PrivacyPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/privacy#webpage',
        url: 'https://remotex.io/privacy',
        name: 'RemoteX Privacy Policy | Zero Screen Retention',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/privacy#breadcrumb',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://remotex.io' },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Privacy Policy',
            item: 'https://remotex.io/privacy',
          },
        ],
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <SupportPageHero
        eyebrow="Legal & Privacy"
        titlePrefix="Privacy"
        titleHighlight="Policy."
        description="RemoteX practices strict data minimization: account auth, device public keys, and metadata-only connection logs — never screen pixels or keystrokes."
        iconSrc="/images/icon-3d-shield.webp"
        iconAlt="3D crystal security shield"
        metaLine="Last updated: December 2026"
      />

      <section className="bg-white pb-16 pt-8">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          <aside className="lg:col-span-4">
            <nav
              aria-label="Privacy policy contents"
              className="rx-neo-glass-card sticky top-24 rounded-2xl p-5"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.07em] text-rx-muted">
                On this page
              </p>
              <ul className="mt-3 space-y-2 text-[13px]">
                {SECTIONS.map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="font-medium text-rx-body transition-colors hover:text-rx-blue"
                    >
                      {s.title}
                    </a>
                  </li>
                ))}
              </ul>
              <div className="mt-5 border-t border-[#E6ECF5] pt-4 text-[12px] text-rx-muted">
                Also review{' '}
                <Link href="/terms" className="font-semibold text-rx-blue hover:underline">
                  Terms of Service
                </Link>{' '}
                and{' '}
                <Link href="/security" className="font-semibold text-rx-blue hover:underline">
                  Security Architecture
                </Link>
                .
              </div>
            </nav>
          </aside>

          <div className="space-y-4 lg:col-span-8">
            {SECTIONS.map((section) => (
              <article
                key={section.id}
                id={section.id}
                className="scroll-mt-24 rounded-2xl border border-[#DCE6F8] bg-white p-6 shadow-sm"
              >
                <h2 className="text-[18px] font-bold text-rx-navy">{section.title}</h2>
                <p className="mt-2.5 text-[14px] leading-relaxed text-rx-body">{section.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
