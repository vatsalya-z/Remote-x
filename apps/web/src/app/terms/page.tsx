import type { Metadata } from 'next';
import Link from 'next/link';
import { SupportPageHero } from '../../components/support/SupportPageHero';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Terms of Service | Authorized Remote Access',
  },
  description:
    'RemoteX terms of service, authorized-access requirements, and anti-abuse policy for Windows, macOS, and Linux.',
  alternates: { canonical: '/terms' },
  openGraph: {
    title: 'RemoteX Terms of Service | Authorized Remote Access',
    description: 'RemoteX commercial terms of service and authorized access policy.',
    url: 'https://remotex.io/terms',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Terms of Service | Authorized Remote Access',
    description: 'Authorized access requirements and acceptable use policy for RemoteX.',
  },
};

const SECTIONS = [
  {
    id: 'authorized-access',
    title: '1. Authorized Access Only',
    body: 'RemoteX must only be used to access, view, or control devices with the explicit authorization of the device owner or authorized user. Every connection requires explicit host approval unless configured with an authorized consent workflow.',
  },
  {
    id: 'prohibited-use',
    title: '2. Prohibited Activities',
    body: 'Unauthorized surveillance, credential harvesting, bypassing operating system security prompts, network scanning, or abusive traffic against signaling or TURN relay infrastructure is strictly prohibited and may result in immediate device revocation and account termination.',
  },
  {
    id: 'preview-builds',
    title: '3. v0.1.0 Preview & Platform Availability',
    body: 'RemoteX is currently offered as a v0.1.0 release. Linux packages are provided as Preview builds while physical GPU validation continues. Planned features marked Coming Soon (such as File Transfer and Clipboard Sync) are not yet covered as generally available capabilities.',
  },
  {
    id: 'security-responsibility',
    title: '4. Account & Device Security',
    body: 'You are responsible for protecting your account credentials, reviewing incoming remote session requests carefully, verifying installer SHA-256 checksums before installation, and revoking compromised device keys immediately.',
  },
  {
    id: 'enforcement',
    title: '5. Suspension & Revocation',
    body: 'To protect users and infrastructure integrity, RemoteX reserves the right to revoke device keys, terminate relay credentials, or suspend accounts involved in confirmed abuse, SSRF probing, or unauthorized access attempts.',
  },
  {
    id: 'contact',
    title: '6. Questions & Disclosures',
    body: 'For licensing inquiries, policy questions, or abuse reports, contact support@remotex.io or security@remotex.io.',
  },
];

export default function TermsPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/terms#webpage',
        url: 'https://remotex.io/terms',
        name: 'RemoteX Terms of Service | Authorized Remote Access',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/terms#breadcrumb',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://remotex.io' },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Terms of Service',
            item: 'https://remotex.io/terms',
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
        eyebrow="Legal & Terms"
        titlePrefix="Terms of"
        titleHighlight="Service."
        description="RemoteX is built exclusively for authorized remote access and user-consented support. Review the rules that keep every device and relay protected."
        iconSrc="/images/icon-3d-gear.webp"
        iconAlt="3D sapphire precision gear"
        metaLine="Last updated: December 2026"
      />

      <section className="bg-white pb-16 pt-8">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          <aside className="lg:col-span-4">
            <nav
              aria-label="Terms of service contents"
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
                <Link href="/privacy" className="font-semibold text-rx-blue hover:underline">
                  Privacy Policy
                </Link>{' '}
                and{' '}
                <Link href="/contact" className="font-semibold text-rx-blue hover:underline">
                  Contact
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
