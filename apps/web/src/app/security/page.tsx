import type { Metadata } from 'next';
import { DefenseLayersInteractive } from '../../components/security/DefenseLayersInteractive';
import { PrivacyBoundariesSection } from '../../components/security/PrivacyBoundariesSection';
import { SecurityCTA } from '../../components/security/SecurityCTA';
import { SECURITY_FAQS } from '../../components/security/securityData';
import { SecurityFAQ } from '../../components/security/SecurityFAQ';
import { SecurityHero } from '../../components/security/SecurityHero';
import { VerificationStripSection } from '../../components/security/VerificationStripSection';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Security Architecture | Ed25519 & DTLS-SRTP',
  },
  description:
    'Explore RemoteX security architecture: Ed25519 device identity, signed WebRTC DTLS-SRTP handshakes, explicit host approval, hardened TURN relays, and zero screen storage.',
  alternates: {
    canonical: '/security',
  },
  openGraph: {
    title: 'RemoteX Security Architecture | Ed25519 & DTLS-SRTP',
    description:
      'Hardware-backed Ed25519 device identity, signed DTLS-SRTP media, explicit host consent, hardened TURN relays, and PostgreSQL RLS isolation.',
    url: 'https://remotex.io/security',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Security Architecture | Ed25519 & DTLS-SRTP',
    description: 'Five independent defense layers protecting every RemoteX remote desktop session.',
  },
};

export default function SecurityPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/security#webpage',
        url: 'https://remotex.io/security',
        name: 'RemoteX Security Architecture | Ed25519 & DTLS-SRTP',
        description:
          'Explore RemoteX security architecture: Ed25519 device identity, signed WebRTC DTLS-SRTP handshakes, explicit host approval, hardened TURN relays, and zero screen storage.',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/security#breadcrumb',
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
            name: 'Security',
            item: 'https://remotex.io/security',
          },
        ],
      },
      {
        '@type': 'FAQPage',
        '@id': 'https://remotex.io/security#faq',
        mainEntity: SECURITY_FAQS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: item.answer,
          },
        })),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <SecurityHero />
      <DefenseLayersInteractive />
      <PrivacyBoundariesSection />
      <VerificationStripSection />
      <SecurityFAQ />
      <SecurityCTA />
    </>
  );
}
