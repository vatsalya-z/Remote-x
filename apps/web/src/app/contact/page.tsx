import type { Metadata } from 'next';
import { ContactClient } from '../../components/support/ContactClient';
import { SupportPageHero } from '../../components/support/SupportPageHero';

export const metadata: Metadata = {
  title: {
    absolute: 'Contact RemoteX | Support & Security Disclosures',
  },
  description:
    'Reach the RemoteX team for technical support, business licensing, or responsible security vulnerability disclosures.',
  alternates: { canonical: '/contact' },
  openGraph: {
    title: 'Contact RemoteX | Support & Security Disclosures',
    description: 'Contact the RemoteX engineering and security team.',
    url: 'https://remotex.io/contact',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Contact RemoteX | Support & Security Disclosures',
    description: 'Support, licensing, and responsible security disclosures.',
  },
};

export default function ContactPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ContactPage',
        '@id': 'https://remotex.io/contact#webpage',
        url: 'https://remotex.io/contact',
        name: 'Contact RemoteX | Support & Security Disclosures',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/contact#breadcrumb',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://remotex.io' },
          { '@type': 'ListItem', position: 2, name: 'Contact', item: 'https://remotex.io/contact' },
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
        eyebrow="Contact"
        titlePrefix="Contact &"
        titleHighlight="security disclosure."
        description="For commercial licensing, operator onboarding, technical support, or responsible vulnerability disclosures, reach our team directly via email or GitHub."
        iconSrc="/images/icon-3d-shield.webp"
        iconAlt="3D crystal security shield"
        primaryCta={{
          label: 'Email support@remotex.io',
          href: 'mailto:support@remotex.io',
          external: true,
        }}
        secondaryCta={{ label: 'Security Architecture', href: '/security' }}
      />
      <ContactClient />
    </>
  );
}
