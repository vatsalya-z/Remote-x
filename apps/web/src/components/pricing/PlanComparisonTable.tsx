'use client';

import { CheckCircleIcon } from '../BrandMark';
import { Reveal3D } from '../Reveal3D';
import type { PlanDto } from './pricingData';

interface ComparisonRow {
  label: string;
  badge?: string;
  renderValue: (plan: PlanDto) => string | boolean;
}

const GROUPS: { title: string; rows: ComparisonRow[] }[] = [
  {
    title: 'Core Security (Every Plan)',
    rows: [
      { label: 'Verified Hardware-Backed Identity', renderValue: () => true },
      { label: 'End-to-End Encrypted Sessions', renderValue: () => true },
      { label: 'Explicit Host Approval & Revocation', renderValue: () => true },
      { label: 'Zero Server-Side Screen Storage', renderValue: () => true },
    ],
  },
  {
    title: 'Devices & Session Capabilities',
    rows: [
      {
        label: 'Registered Devices',
        renderValue: (p) => `Up to ${p.entitlements.maxDevices}`,
      },
      {
        label: 'Priority Global Relay Routing',
        renderValue: (p) => p.entitlements.priorityRelay,
      },
      {
        label: 'Multi-Monitor Support',
        badge: 'Preview',
        renderValue: (p) => p.entitlements.allowMultiMonitor,
      },
      {
        label: 'Encrypted File Transfer',
        badge: 'Coming Soon',
        renderValue: (p) => p.entitlements.allowFileTransfer,
      },
    ],
  },
  {
    title: 'Developer & API Quotas',
    rows: [
      {
        label: 'Developer Apps',
        renderValue: (p) => String(p.entitlements.maxDeveloperApps ?? 1),
      },
      {
        label: 'Webhook Endpoints',
        renderValue: (p) => String(p.entitlements.maxWebhooks ?? 1),
      },
      {
        label: 'Public API Rate Limit',
        renderValue: (p) => `${p.entitlements.publicApiRequestsPerMinute ?? 30} req/min`,
      },
      {
        label: 'Monthly Public API Quota',
        renderValue: (p) =>
          (p.entitlements.publicApiMonthlyRequests ?? 1000).toLocaleString('en-US'),
      },
    ],
  },
];

export function PlanComparisonTable({ plans }: { plans: PlanDto[] }) {
  return (
    <section aria-labelledby="compare-heading" className="bg-white py-12 sm:py-16">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal3D>
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex rounded-full border border-[#DBEAFE] bg-[#EEF5FF] px-3 py-1 text-[11px] font-semibold text-rx-blue">
              Compare Plans
            </span>
            <h2
              id="compare-heading"
              className="mt-3 text-balance text-[28px] font-bold tracking-tight text-rx-navy sm:text-[34px]"
            >
              Every limit and security guarantee, side by side.
            </h2>
            <p className="mt-2 text-balance text-[14.5px] leading-relaxed text-rx-body">
              Clear entitlements driven directly by the RemoteX billing catalogue.
            </p>
          </div>
        </Reveal3D>

        <div className="mt-9 overflow-hidden rounded-2xl border border-[#DCE6F8] bg-white shadow-[0_14px_40px_-24px_rgba(21,94,239,0.22)]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-[13.5px]">
              <thead>
                <tr className="border-b border-[#E6ECF5] bg-[#F5F8FF]">
                  <th
                    scope="col"
                    className="w-[40%] px-5 py-4 text-[12px] font-bold uppercase tracking-[0.06em] text-rx-muted"
                  >
                    Feature / Quota
                  </th>
                  {plans.map((plan) => (
                    <th
                      key={plan.code}
                      scope="col"
                      className={`w-[20%] px-4 py-4 text-center text-[14px] font-bold ${
                        plan.code === 'pro' ? 'text-rx-blue' : 'text-rx-navy'
                      }`}
                    >
                      {plan.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {GROUPS.map((group) => (
                  <GroupRows
                    key={group.title}
                    title={group.title}
                    rows={group.rows}
                    plans={plans}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

function GroupRows({
  title,
  rows,
  plans,
}: {
  title: string;
  rows: ComparisonRow[];
  plans: PlanDto[];
}) {
  return (
    <>
      <tr className="border-y border-[#E6ECF5] bg-[#F8FAFF]">
        <th
          colSpan={plans.length + 1}
          scope="colgroup"
          className="px-5 py-2.5 text-[11px] font-bold uppercase tracking-[0.07em] text-rx-navy"
        >
          {title}
        </th>
      </tr>
      {rows.map((row) => (
        <tr key={row.label} className="border-b border-[#F1F5F9] last:border-b-0">
          <th scope="row" className="px-5 py-3.5 font-medium text-rx-navy">
            <span className="inline-flex flex-wrap items-center gap-2">
              <span>{row.label}</span>
              {row.badge ? (
                <span
                  className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                    row.badge === 'Preview'
                      ? 'border-[#BFDBFE] bg-[#EFF6FF] text-rx-blue'
                      : 'border-[#CBD5E1] bg-[#EEF2F6] text-rx-body'
                  }`}
                >
                  {row.badge}
                </span>
              ) : null}
            </span>
          </th>
          {plans.map((plan) => {
            const val = row.renderValue(plan);
            return (
              <td
                key={plan.code}
                className={`px-4 py-3.5 text-center font-semibold ${
                  plan.code === 'pro' ? 'bg-[#F5F9FF]/60' : ''
                }`}
              >
                {typeof val === 'boolean' ? (
                  val ? (
                    <span className="inline-flex justify-center" aria-label="Included">
                      <CheckCircleIcon className="h-[18px] w-[18px] text-rx-success" />
                    </span>
                  ) : (
                    <span className="text-slate-300" aria-label="Not included">
                      &mdash;
                    </span>
                  )
                ) : (
                  <span className="text-rx-navy">{val}</span>
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
