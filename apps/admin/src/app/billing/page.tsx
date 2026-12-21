export default function AdminBillingPage() {
  return (
    <div className="max-w-4xl space-y-2">
      <h1 className="text-2xl font-bold">Subscriptions &amp; Payment Status</h1>
      <p className="text-sm text-slate-600">
        Inspect customer subscriptions, Razorpay/Stripe status, and entitlement quotas via{' '}
        <code>GET /api/v1/admin/billing/subscriptions</code>.
      </p>
    </div>
  );
}
