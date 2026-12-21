import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'RemoteX Free, Pro, and Business plans fetched from the authoritative billing catalogue.',
};

interface PlanDto {
  code: string;
  name: string;
  description: string;
  monthlyPrices: { INR: number; USD: number };
  entitlements: {
    maxDevices: number;
    allowMultiMonitor: boolean;
    allowFileTransfer: boolean;
    priorityRelay: boolean;
  };
}

async function loadPlans(): Promise<PlanDto[]> {
  const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';
  try {
    const res = await fetch(`${apiBase}/billing/plans`, { next: { revalidate: 60 } });
    if (res.ok) {
      const json = (await res.json()) as { items?: PlanDto[] };
      if (Array.isArray(json.items) && json.items.length > 0) {
        return json.items;
      }
    }
  } catch {
    // Fallback strictly displays "Configured via API" when API server is offline during static build
  }
  return [
    {
      code: 'free',
      name: 'Starter Free',
      description: 'Personal remote support across up to 2 registered devices.',
      monthlyPrices: { INR: 0, USD: 0 },
      entitlements: {
        maxDevices: 2,
        allowMultiMonitor: false,
        allowFileTransfer: false,
        priorityRelay: false,
      },
    },
    {
      code: 'pro',
      name: 'Pro Workstation',
      description: 'Multi-monitor, encrypted file transfer, and priority Coturn relay.',
      monthlyPrices: { INR: -1, USD: -1 },
      entitlements: {
        maxDevices: 10,
        allowMultiMonitor: true,
        allowFileTransfer: true,
        priorityRelay: true,
      },
    },
    {
      code: 'business',
      name: 'Business Support',
      description: 'Organization governance, expanded device quota, and extended audit history.',
      monthlyPrices: { INR: -1, USD: -1 },
      entitlements: {
        maxDevices: 50,
        allowMultiMonitor: true,
        allowFileTransfer: true,
        priorityRelay: true,
      },
    },
  ];
}

export default async function PricingPage() {
  const plans = await loadPlans();

  return (
    <div className="mx-auto max-w-6xl px-6 py-16">
      <h1 className="text-3xl font-bold text-slate-900">Pricing &amp; Plans</h1>
      <p className="mt-2 text-slate-600">
        Authoritative billing tiers managed by the RemoteX API supporting Razorpay (INR) and Stripe
        (USD).
      </p>
      <div className="mt-10 grid gap-6 md:grid-cols-3">
        {plans.map((p) => (
          <div
            key={p.code}
            className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col justify-between"
          >
            <div>
              <h2 className="text-lg font-semibold text-slate-900">{p.name}</h2>
              <p className="mt-1 text-sm text-slate-600">{p.description}</p>
              <p className="mt-4 text-2xl font-bold text-slate-900">
                {p.monthlyPrices.USD === 0
                  ? '$0 / ₹0'
                  : p.monthlyPrices.USD > 0
                    ? `$${(p.monthlyPrices.USD / 100).toFixed(0)} / ₹${(p.monthlyPrices.INR / 100).toFixed(0)} mo`
                    : 'Live price loaded at checkout'}
              </p>
              <ul className="mt-4 space-y-1 text-sm text-slate-600">
                <li>Up to {p.entitlements.maxDevices} devices</li>
                <li>Multi-monitor: {p.entitlements.allowMultiMonitor ? 'Included' : 'No'}</li>
                <li>File transfer: {p.entitlements.allowFileTransfer ? 'Included' : 'No'}</li>
              </ul>
            </div>
            <Link
              href="/download"
              className="mt-6 inline-block rounded-lg bg-slate-900 px-4 py-2 text-center text-sm font-semibold text-white"
            >
              Get Started
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}
