export interface PlanEntitlements {
  maxDevices: number;
  allowMultiMonitor: boolean;
  allowFileTransfer: boolean;
  priorityRelay: boolean;
  maxDeveloperApps?: number;
  maxWebhooks?: number;
  publicApiRequestsPerMinute?: number;
  publicApiMonthlyRequests?: number;
}

export interface PlanDto {
  code: string;
  name: string;
  description: string;
  monthlyPrices: {
    INR: number;
    USD: number;
  };
  entitlements: PlanEntitlements;
}

export type CurrencyCode = 'USD' | 'INR';

export const FALLBACK_PLANS: PlanDto[] = [
  {
    code: 'free',
    name: 'Starter Free',
    description: 'Single-user personal support across up to 2 registered devices.',
    monthlyPrices: { INR: 0, USD: 0 },
    entitlements: {
      maxDevices: 2,
      allowMultiMonitor: false,
      allowFileTransfer: false,
      priorityRelay: false,
      maxDeveloperApps: 1,
      maxWebhooks: 1,
      publicApiRequestsPerMinute: 30,
      publicApiMonthlyRequests: 1000,
    },
  },
  {
    code: 'pro',
    name: 'Pro Workstation',
    description: 'Multi-monitor, encrypted file transfer, and priority Coturn relay routing.',
    monthlyPrices: { INR: -1, USD: -1 },
    entitlements: {
      maxDevices: 10,
      allowMultiMonitor: true,
      allowFileTransfer: true,
      priorityRelay: true,
      maxDeveloperApps: 3,
      maxWebhooks: 5,
      publicApiRequestsPerMinute: 120,
      publicApiMonthlyRequests: 25000,
    },
  },
  {
    code: 'business',
    name: 'Business Support',
    description: 'Team device management, expanded audit history, and priority support routing.',
    monthlyPrices: { INR: -1, USD: -1 },
    entitlements: {
      maxDevices: 50,
      allowMultiMonitor: true,
      allowFileTransfer: true,
      priorityRelay: true,
      maxDeveloperApps: 10,
      maxWebhooks: 25,
      publicApiRequestsPerMinute: 600,
      publicApiMonthlyRequests: 250000,
    },
  },
];

export interface PlanDisplayMeta {
  badge: string;
  icon: string;
  iconAlt: string;
  ctaLabel: string;
  ctaHref: string;
  highlighted: boolean;
  footnote: string;
}

export const PLAN_DISPLAY_META: Record<string, PlanDisplayMeta> = {
  free: {
    badge: 'Personal',
    icon: '/images/icon-3d-monitor.webp',
    iconAlt: '3D glossy desktop monitor representing Starter Free',
    ctaLabel: 'Download Free',
    ctaHref: '/download',
    highlighted: false,
    footnote: 'No credit card required',
  },
  pro: {
    badge: 'Most Popular',
    icon: '/images/icon-3d-chip.webp',
    iconAlt: '3D performance microchip representing Pro Workstation',
    ctaLabel: 'Get Started with Pro',
    ctaHref: '/download',
    highlighted: true,
    footnote: 'Managed via authoritative billing API',
  },
  business: {
    badge: 'Teams & IT',
    icon: '/images/features-rx-chip.webp',
    iconAlt: '3D layered RemoteX RX chip representing Business Support',
    ctaLabel: 'Contact for Business',
    ctaHref: '/contact',
    highlighted: false,
    footnote: 'Expanded device & API quotas',
  },
};

export const PRICING_FAQS = [
  {
    question: 'What is included in the Starter Free plan?',
    answer:
      'Starter Free supports personal remote access across up to 2 registered devices at $0 / ₹0 per month. It includes the exact same Ed25519 device identity, signed WebRTC DTLS-SRTP media encryption, explicit host approval, and zero server screen storage as paid plans.',
  },
  {
    question: 'How do USD and INR billing work?',
    answer:
      'RemoteX supports dual-currency monthly billing loaded directly from the authoritative API catalogue: USD plans bill via Stripe, and INR plans bill via Razorpay. When the billing API is unreachable during static generation, plans show live checkout pricing rather than stale hardcoded figures.',
  },
  {
    question: 'Is encryption or security restricted to paid plans?',
    answer:
      'No. Core cryptographic security — Ed25519 identity, replay nonces, signed SDP DTLS fingerprints, explicit host approval, OS-native privacy prompts, and zero server screen storage — is included unconditionally on Starter Free, Pro, and Business.',
  },
  {
    question: 'Are Multi-Monitor and File Transfer enabled right now?',
    answer:
      'Pro and Business plans include entitlements for both capabilities as they ship. Multi-Monitor Support is currently in Preview, and native cross-platform File Transfer is marked Coming Soon while end-to-end validation completes.',
  },
];

export function formatPlanPrice(plan: PlanDto, currency: CurrencyCode): string {
  const minor = plan.monthlyPrices[currency];
  if (minor === 0) {
    return currency === 'USD' ? '$0' : '₹0';
  }
  if (minor < 0) {
    return 'Live price at checkout';
  }
  const major = minor / 100;
  if (currency === 'USD') {
    return `$${major.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  }
  return `₹${major.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}
