import type { Metadata } from 'next';
import { ArchitectureSection3D } from '../../components/features/ArchitectureSection3D';
import { FeatureGrid } from '../../components/features/FeatureGrid';
import { FeaturesCTA } from '../../components/features/FeaturesCTA';
import { FeaturesHero } from '../../components/features/FeaturesHero';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Features | Secure Remote Desktop & Remote Support',
  },
  description:
    'Explore RemoteX features for remote desktop access, secure device connections, remote support, and cross-platform remote access across Windows, macOS, and Linux.',
  alternates: {
    canonical: '/features',
  },
  openGraph: {
    title: 'RemoteX Features | Secure Remote Desktop & Remote Support',
    description:
      'Explore RemoteX features for remote desktop access, secure device connections, remote support, and cross-platform remote access across Windows, macOS, and Linux.',
    url: 'https://remotex.io/features',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Features | Secure Remote Desktop & Remote Support',
    description:
      'High-performance native remote access with end-to-end encryption and permission-first controls for Windows, macOS, and Linux.',
  },
};

export default function FeaturesPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/features#webpage',
        url: 'https://remotex.io/features',
        name: 'RemoteX Features | Secure Remote Desktop & Remote Support',
        description:
          'Explore RemoteX features for remote desktop access, secure device connections, remote support, and cross-platform remote access across Windows, macOS, and Linux.',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/features#breadcrumb',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Home',
            item: 'https://remotex.io',
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Features',
            item: 'https://remotex.io/features',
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
      <FeaturesHero />
      <FeatureGrid />
      <ArchitectureSection3D />
      <FeaturesCTA />
    </>
  );
}
