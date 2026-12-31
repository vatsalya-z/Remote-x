import { FAQSection } from '../components/FAQSection';
import { HOMEPAGE_FAQS } from '../components/faqData';
import { FeatureCard } from '../components/FeatureCard';
import { FinalCTA } from '../components/FinalCTA';
import { HeroSection } from '../components/HeroSection';
import { HowItWorks } from '../components/HowItWorks';
import { PlatformDownloadSection } from '../components/PlatformDownloadSection';
import { PlatformTrustStrip } from '../components/PlatformTrustStrip';
import { ProductPrinciplesSection } from '../components/ProductPrinciplesSection';
import { Reveal3D } from '../components/Reveal3D';
import { SecurityPanel } from '../components/SecurityPanel';
import { UseCaseCard } from '../components/UseCaseCard';

const CORE_FEATURES = [
  {
    title: 'High Performance',
    description:
      'Built around native system capabilities and WebRTC transport for responsive remote access.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <path
          d="M13 2.5L5.5 13H12l-1 8.5 7.5-10.5H12l1-8.5z"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
  {
    title: 'Security by Design',
    description:
      'Device identity verification, encrypted communication, and explicit host approval help protect remote sessions.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <path
          d="M12 2.8l7 2.8v5.2c0 4.4-3 8.1-7 9.6-4-1.5-7-5.2-7-9.6V5.6l7-2.8z"
          strokeLinejoin="round"
        />
        <path d="M9 12l2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    title: 'Cross-Platform Architecture',
    description:
      'Designed to support Windows, macOS, and Linux through platform-specific native integrations.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <rect x="2.5" y="4" width="13" height="9" rx="1.8" />
        <rect x="13" y="10.5" width="8.5" height="6.5" rx="1.4" fill="#EFF6FF" />
        <path d="M6 16.5h4.5M8.25 13v3.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    title: 'Built for IT Workflows',
    description:
      'A foundation for professional remote assistance, device management, and support operations.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <path
          d="M8 9l-3 3 3 3M16 9l3 3-3 3M13.5 6.5l-3 11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
  },
];

const USE_CASES = [
  {
    id: 'use-case-personal',
    title: 'Personal Remote Access',
    description: 'Access your own devices remotely with OS-native prompts and explicit consent.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <rect x="3" y="4.5" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16.5V20" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'use-case-it-support',
    title: 'IT Support',
    description: 'Troubleshoot issues while giving hosts clear control over viewing and input.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="3.5" />
        <path
          d="M5.6 5.6l3.8 3.8M14.6 14.6l3.8 3.8M18.4 5.6l-3.8 3.8M9.4 14.6l-3.8 3.8"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
  {
    id: 'use-case-teams',
    title: 'Remote Teams',
    description: 'Collaborate across Windows, macOS, and Linux preview workstations.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <circle cx="9" cy="8.5" r="3" />
        <path d="M3.5 18.5c0-2.8 2.5-5 5.5-5s5.5 2.2 5.5 5" strokeLinecap="round" />
        <circle cx="16.8" cy="9.5" r="2.3" />
        <path d="M16.8 14.2c2 0 3.7 1.5 3.7 3.6" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    id: 'use-case-business',
    title: 'Business Operations',
    description: 'Support business devices with metadata-only logging and instant revocation.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        className="h-[18px] w-[18px]"
        aria-hidden="true"
      >
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path
          d="M8.5 7V5a1.5 1.5 0 011.5-1.5h4A1.5 1.5 0 0115.5 5v2M3 12.5h18"
          strokeLinecap="round"
        />
      </svg>
    ),
  },
];

export default function HomePage() {
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': 'https://remotex.io/#organization',
        name: 'RemoteX',
        url: 'https://remotex.io',
        description:
          'RemoteX is a cross-platform remote desktop application designed for secure remote access and support across Windows, macOS, and Linux.',
        sameAs: ['https://github.com/vatsalya-z/Remote-x'],
      },
      {
        '@type': 'WebSite',
        '@id': 'https://remotex.io/#website',
        url: 'https://remotex.io',
        name: 'RemoteX',
        publisher: { '@id': 'https://remotex.io/#organization' },
        inLanguage: 'en',
      },
      {
        '@type': 'SoftwareApplication',
        '@id': 'https://remotex.io/#software',
        name: 'RemoteX',
        applicationCategory: 'UtilitiesApplication',
        operatingSystem:
          'Windows 10/11 (x64), macOS 10.15+ (Universal Apple Silicon & Intel), Linux (x86_64 preview)',
        softwareVersion: '0.1.0',
        downloadUrl: 'https://github.com/vatsalya-z/Remote-x/releases/tag/v0.1.0',
        description:
          'RemoteX is a cross-platform remote desktop application built with Rust, Tauri 2, and WebRTC DTLS-SRTP for secure remote access and support across Windows, macOS, and Linux.',
        publisher: { '@id': 'https://remotex.io/#organization' },
      },
      {
        '@type': 'FAQPage',
        '@id': 'https://remotex.io/#faq',
        mainEntity: HOMEPAGE_FAQS.map((item) => ({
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

      <HeroSection />
      <PlatformTrustStrip />

      {/* Core Features — interactive 3D tilt cards */}
      <section id="features" aria-labelledby="features-heading" className="bg-white py-10 sm:py-12">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <Reveal3D>
            <div className="mx-auto max-w-2xl text-center">
              <h2
                id="features-heading"
                className="text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
              >
                Everything you need for secure remote access.
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-rx-body">
                Designed for reliable remote connections, clear user permissions, and professional
                support workflows.
              </p>
            </div>
          </Reveal3D>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {CORE_FEATURES.map((feature, idx) => (
              <Reveal3D key={feature.title} delayMs={idx * 75} className="h-full">
                <FeatureCard
                  title={feature.title}
                  description={feature.description}
                  icon={feature.icon}
                />
              </Reveal3D>
            ))}
          </div>
        </div>
      </section>

      <PlatformDownloadSection />
      <HowItWorks />
      <SecurityPanel />

      {/* Use Cases — interactive 3D tilt cards */}
      <section
        id="use-cases"
        aria-labelledby="use-cases-heading"
        className="bg-rx-section/60 py-12 sm:py-14"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <Reveal3D>
            <div className="mx-auto max-w-2xl text-center">
              <h2
                id="use-cases-heading"
                className="text-[26px] font-bold tracking-tight text-rx-navy sm:text-[30px]"
              >
                One remote desktop. Multiple ways to work.
              </h2>
              <p className="mt-1.5 text-[13.5px] text-rx-body">
                Flexible remote access for individuals, technical support, and distributed teams.
              </p>
            </div>
          </Reveal3D>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {USE_CASES.map((item, idx) => (
              <Reveal3D key={item.id} delayMs={idx * 75} className="h-full">
                <UseCaseCard
                  id={item.id}
                  title={item.title}
                  description={item.description}
                  icon={item.icon}
                />
              </Reveal3D>
            ))}
          </div>
        </div>
      </section>

      <ProductPrinciplesSection />
      <FAQSection />
      <FinalCTA />
    </>
  );
}
