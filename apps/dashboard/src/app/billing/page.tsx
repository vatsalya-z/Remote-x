'use client';

import { useState } from 'react';
import { dashboardApi } from '../../lib/api';

interface PlanDto {
  code: string;
  name: string;
  description: string;
  monthlyPrices: { INR: number; USD: number };
}

export default function BillingPage() {
  const [plans, setPlans] = useState<PlanDto[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  const loadPlans = async () => {
    try {
      const res = await dashboardApi<{ items: PlanDto[] }>('/billing/plans');
      setPlans(res.items);
      setStatus(`Loaded ${res.items.length} plans from API catalogue.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Unable to reach billing API.');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Billing &amp; Subscriptions</h1>
          <p className="text-sm text-slate-600">
            Supports Razorpay (INR) and Stripe (USD). Entitlements activate only after verified
            backend webhooks.
          </p>
        </div>
        <button
          type="button"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          onClick={() => void loadPlans()}
        >
          Refresh Plans
        </button>
      </div>
      {status ? <p className="text-xs text-slate-600">{status}</p> : null}
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => (
          <div key={p.code} className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">{p.name}</h2>
            <p className="mt-1 text-xs text-slate-600">{p.description}</p>
            <p className="mt-3 font-bold">
              ${(p.monthlyPrices.USD / 100).toFixed(0)} USD / ₹
              {(p.monthlyPrices.INR / 100).toFixed(0)} INR
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
