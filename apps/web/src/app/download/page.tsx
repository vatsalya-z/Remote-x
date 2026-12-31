import type { Metadata } from 'next';
import { DownloadPortalClient } from '../../components/DownloadPortalClient';

export const metadata: Metadata = {
  title: {
    absolute: 'Download RemoteX v0.1.0 | macOS, Windows & Linux Installers',
  },
  description:
    'Download verified RemoteX v0.1.0 native desktop installers for macOS Universal (Apple Silicon & Intel, macOS 10.15+), Windows x64 (.exe, .msi), and Linux preview (.deb, .rpm, .AppImage) with SHA-256 checksums.',
  alternates: {
    canonical: '/download',
  },
  openGraph: {
    title: 'Download RemoteX v0.1.0 | macOS, Windows & Linux Installers',
    description:
      'Auto-detected native installers for macOS Universal (Apple Silicon & Intel), Windows 10/11 x64, and Linux preview with verified SHA-256 checksums.',
    url: 'https://remotex.io/download',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Download RemoteX v0.1.0 | macOS, Windows & Linux Installers',
    description: 'Get verified native RemoteX desktop installers with SHA-256 integrity checksums.',
  },
};

export default function DownloadPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/download#webpage',
        url: 'https://remotex.io/download',
        name: 'Download RemoteX v0.1.0 | macOS, Windows & Linux Installers',
        description:
          'Download verified RemoteX v0.1.0 native desktop installers for macOS Universal (Apple Silicon & Intel, macOS 10.15+), Windows x64 (.exe, .msi), and Linux preview (.deb, .rpm, .AppImage) with SHA-256 checksums.',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/download#breadcrumb',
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
            name: 'Download',
            item: 'https://remotex.io/download',
          },
        ],
      },
      {
        '@type': 'SoftwareApplication',
        '@id': 'https://remotex.io/download#software',
        name: 'RemoteX',
        applicationCategory: 'UtilitiesApplication',
        operatingSystem:
          'macOS 10.15+ (Universal Apple Silicon & Intel), Windows 10/11 (x64), Linux (x86_64 preview)',
        softwareVersion: '0.1.0',
        downloadUrl: 'https://github.com/vatsalya-z/Remote-x/releases/tag/v0.1.0',
        publisher: { '@id': 'https://remotex.io/#organization' },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <DownloadPortalClient />
    </>
  );
}
