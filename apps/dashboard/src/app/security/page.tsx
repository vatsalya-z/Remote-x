export default function CustomerSecurityPage() {
  return (
    <div className="max-w-4xl space-y-3">
      <h1 className="text-2xl font-bold">Security &amp; Audit Events</h1>
      <p className="text-sm text-slate-600">
        Review immutable security audit events via <code>GET /api/v1/account/audit-logs</code> and
        revoke compromised device credentials immediately.
      </p>
    </div>
  );
}
