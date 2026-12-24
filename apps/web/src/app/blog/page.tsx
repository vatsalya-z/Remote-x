import type { Metadata } from 'next';
import { BlogUpdatesClient } from '../../components/support/BlogUpdatesClient';
import { SupportPageHero } from '../../components/support/SupportPageHero';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Engineering Blog | Architecture & Release Updates',
  },
  description:
    'Architecture notes, low-latency H.264 pipeline benchmarks, security milestones, and release updates from the RemoteX team.',
  alternates: { canonical: '/blog' },
  openGraph: {
    title: 'RemoteX Engineering Blog | Architecture & Release Updates',
    description: 'Architecture notes and verification milestones from the RemoteX team.',
    url: 'https://remotex.io/blog',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Engineering Blog | Architecture & Release Updates',
    description: 'Architecture notes, performance work, and v0.1.0 release milestones.',
  },
};

export default function BlogPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/blog#webpage',
        url: 'https://remotex.io/blog',
        name: 'RemoteX Engineering Blog | Architecture & Release Updates',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'Blog',
        '@id': 'https://remotex.io/blog#blog',
        name: 'RemoteX Engineering Notes',
        url: 'https://remotex.io/blog',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/blog#breadcrumb',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://remotex.io' },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: 'https://remotex.io/blog' },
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
        eyebrow="Engineering Updates"
        titlePrefix="Notes from building"
        titleHighlight="RemoteX."
        description="Transparent architecture notes, low-latency media pipeline decisions, security milestones, and release updates across Windows, macOS, and Linux."
        iconSrc="/images/icon-3d-chip.webp"
        iconAlt="3D performance microchip illustration"
        primaryCta={{ label: 'View v0.1.0 Releases', href: '/download' }}
        secondaryCta={{ label: 'Security Architecture', href: '/security' }}
      />
      <BlogUpdatesClient />
    </>
  );
}
