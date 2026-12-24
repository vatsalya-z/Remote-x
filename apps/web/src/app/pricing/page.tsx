import type { Metadata } from 'next';
import { PlanComparisonTable } from '../../components/pricing/PlanComparisonTable';
import { PricingCTA } from '../../components/pricing/PricingCTA';
import { FALLBACK_PLANS, PRICING_FAQS, type PlanDto } from '../../components/pricing/pricingData';
import { PricingFAQ } from '../../components/pricing/PricingFAQ';
import { PricingPlansInteractive } from '../../components/pricing/PricingPlansInteractive';
import { PricingSecurityStrip } from '../../components/pricing/PricingSecurityStrip';

export const metadata: Metadata = {
  title: {
    absolute: 'RemoteX Pricing | Free, Pro & Business Plans',
  },
  description:
    'Compare RemoteX Starter Free, Pro Workstation, and Business Support plans with transparent USD (Stripe) and INR (Razorpay) billing and full core security on every tier.',
  alternates: {
    canonical: '/pricing',
  },
  openGraph: {
    title: 'RemoteX Pricing | Free, Pro & Business Plans',
    description:
      'Start free on up to 2 devices with Ed25519 identity and signed DTLS-SRTP media. Transparent USD & INR pricing from the live RemoteX billing catalogue.',
    url: 'https://remotex.io/pricing',
    siteName: 'RemoteX',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RemoteX Pricing | Free, Pro & Business Plans',
    description:
      'Compare RemoteX Free, Pro, and Business plans with full core security included on every tier.',
  },
};

async function loadPlans(): Promise<{ plans: PlanDto[]; isLiveCatalog: boolean }> {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';
  try {
    const res = await fetch(`${apiBase}/billing/plans`, { next: { revalidate: 60 } });
    if (res.ok) {
      const json = (await res.json()) as { items?: PlanDto[] };
      if (Array.isArray(json.items) && json.items.length > 0) {
        return { plans: json.items, isLiveCatalog: true };
      }
    }
  } catch {
    // Offline build fallback keeps -1 sentinel so checkout loads authoritative prices live.
  }
  return { plans: FALLBACK_PLANS, isLiveCatalog: false };
}

export default async function PricingPage() {
  const { plans, isLiveCatalog } = await loadPlans();

  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': 'https://remotex.io/pricing#webpage',
        url: 'https://remotex.io/pricing',
        name: 'RemoteX Pricing | Free, Pro & Business Plans',
        description:
          'Compare RemoteX Starter Free, Pro Workstation, and Business Support plans with transparent USD (Stripe) and INR (Razorpay) billing and full core security on every tier.',
        isPartOf: { '@id': 'https://remotex.io/#website' },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': 'https://remotex.io/pricing#breadcrumb',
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
            name: 'Pricing',
            item: 'https://remotex.io/pricing',
          },
        ],
      },
      {
        '@type': 'FAQPage',
        '@id': 'https://remotex.io/pricing#faq',
        mainEntity: PRICING_FAQS.map((item) => ({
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
      <PricingPlansInteractive plans={plans} isLiveCatalog={isLiveCatalog} />
      <PlanComparisonTable plans={plans} />
      <PricingSecurityStrip />
      <PricingFAQ />
      <PricingCTA />
    </>
  );
}
