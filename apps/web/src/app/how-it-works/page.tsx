import type { Metadata } from 'next';
import { ConnectionLifecycleInteractive } from '../../components/how-it-works/ConnectionLifecycleInteractive';
import { HOW_IT_WORKS_FAQS, LIFECYCLE_STEPS } from '../../components/how-it-works/howItWorksData';
import { HowItWorksCTA } from '../../components/how-it-works/HowItWorksCTA';
import { HowItWorksFAQ } from '../../components/how-it-works/HowItWorksFAQ';
import { HowItWorksHero } from '../../components/how-it-works/HowItWorksHero';
import { PlatformPermissionsGrid } from '../../components/how-it-works/PlatformPermissionsGrid';
import { SignalingVsMediaSection } from '../../components/how-it-works/SignalingVsMediaSection';

export const metadata: Metadata = {
  title: {
    absolute: 'How RemoteX Works | Secure Peer-to-Peer Remote Desktop',
  },
  description:
    'Learn how RemoteX connects Windows, macOS, and Linux devices using Ed25519 device identity, explicit host approval, and encrypted peer-to-peer WebRTC DTLS-SRTP media.',
  alternates: {
    canonical: '/how-it-works',
  },
  openGraph: {
    title: 'How RemoteX Works | Secure Peer-to-Peer Remote Desktop',
    description:
      'Step-by-step look at RemoteX Ed25519 device identity, WSS signaling separation, host consent, and encrypted WebRTC DTLS-SRTP media transport.',
    url: 'https://remotex.io/how-it-works',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'How RemoteX Works | Secure Peer-to-Peer Remote Desktop',
    description:
      'See how RemoteX separates signaling metadata from direct peer-to-peer DTLS-SRTP remote desktop media.',
  },
};

export default function HowItWorksPage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/how-it-works#webpage',
        url: 'https://remotex.io/how-it-works',
        name: 'How RemoteX Works | Secure Peer-to-Peer Remote Desktop',
        description:
          'Learn how RemoteX connects Windows, macOS, and Linux devices using Ed25519 device identity, explicit host approval, and encrypted peer-to-peer WebRTC DTLS-SRTP media.',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/how-it-works#breadcrumb',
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
            name: 'How It Works',
            item: 'https://remotex.io/how-it-works',
          },
        ],
      },
      {
        '@type': 'HowTo',
        '@id': 'https://remotex.io/how-it-works#howto',
        name: 'How to Establish a Secure RemoteX Session',
        description:
          'RemoteX establishes encrypted peer-to-peer remote desktop sessions in four transparent steps.',
        step: LIFECYCLE_STEPS.map((s) => ({
          '@type': 'HowToStep',
          position: Number(s.number),
          name: s.title,
          text: s.description,
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': 'https://remotex.io/how-it-works#faq',
        mainEntity: HOW_IT_WORKS_FAQS.map((item) => ({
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
      <HowItWorksHero />
      <ConnectionLifecycleInteractive />
      <SignalingVsMediaSection />
      <PlatformPermissionsGrid />
      <HowItWorksFAQ />
      <HowItWorksCTA />
    </>
  );
}
