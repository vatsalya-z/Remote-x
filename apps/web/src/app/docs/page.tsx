import type { Metadata } from 'next';
import { DocsInteractiveHub } from '../../components/support/DocsInteractiveHub';
import { SupportPageHero } from '../../components/support/SupportPageHero';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Documentation | Setup, Permissions & Security',
  },
  description:
    'Getting started guides, platform permission setup for macOS, Windows, and Linux preview, security overview, and installer SHA-256 verification.',
  alternates: { canonical: '/docs' },
  openGraph: {
    title: 'RemoteX Documentation | Setup, Permissions & Security',
    description:
      'Getting started, platform permissions, privacy commitments, and installer verification guides for RemoteX.',
    url: 'https://remotex.io/docs',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Documentation | Setup, Permissions & Security',
    description: 'RemoteX onboarding, platform permissions, and installer verification guides.',
  },
};

export default function DocsPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/docs#webpage',
        url: 'https://remotex.io/docs',
        name: 'RemoteX Documentation | Setup, Permissions & Security',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/docs#breadcrumb',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://remotex.io' },
          { '@type': 'ListItem', position: 2, name: 'Documentation', item: 'https://remotex.io/docs' },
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
        eyebrow="Documentation"
        titlePrefix="Setup & user"
        titleHighlight="documentation."
        description="Everything you need to install RemoteX, allow native system permissions on macOS, Windows, and Linux, and verify downloaded installers with SHA-256 checksums."
        iconSrc="/images/icon-3d-clipboard.webp"
        iconAlt="3D frosted glass documentation clipboard"
        primaryCta={{ label: 'Download RemoteX', href: '/download' }}
        secondaryCta={{
          label: 'Security Overview',
          href: '/security',
        }}
      />
      <DocsInteractiveHub />
    </>
  );
}
