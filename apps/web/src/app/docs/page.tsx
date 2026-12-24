import type { Metadata } from 'next';
import { DocsInteractiveHub } from '../../components/support/DocsInteractiveHub';
import { SupportPageHero } from '../../components/support/SupportPageHero';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Documentation | Setup, Permissions & Architecture',
  },
  description:
    'Setup guides for macOS TCC, Windows UIPI/DPAPI, Linux Wayland/X11 preview, Coturn TURN relay hardening, and SHA-256 installer verification.',
  alternates: { canonical: '/docs' },
  openGraph: {
    title: 'RemoteX Documentation | Setup, Permissions & Architecture',
    description:
      'OS permission onboarding, signaling architecture, Coturn relay setup, and installer verification guides for RemoteX.',
    url: 'https://remotex.io/docs',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Documentation | Setup, Permissions & Architecture',
    description: 'RemoteX deployment, security, and OS permission setup guides.',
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
        name: 'RemoteX Documentation | Setup, Permissions & Architecture',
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
        titlePrefix="Engineering & user"
        titleHighlight="documentation."
        description="Comprehensive architecture guides, OS permission onboarding (macOS TCC, Windows UIPI, Linux XDG Portals), Coturn relay configuration, and SHA-256 verification commands."
        iconSrc="/images/icon-3d-clipboard.webp"
        iconAlt="3D frosted glass documentation clipboard"
        primaryCta={{ label: 'Download RemoteX', href: '/download' }}
        secondaryCta={{
          label: 'Browse docs/ on GitHub ↗',
          href: 'https://github.com/vatsalya-z/Remote-x/tree/main/docs',
          external: true,
        }}
      />
      <DocsInteractiveHub />
    </>
  );
}
