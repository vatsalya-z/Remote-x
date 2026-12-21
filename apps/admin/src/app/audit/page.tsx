export default function AdminAuditPage() {
  return (
    <div className="max-w-4xl space-y-2">
      <h1 className="text-2xl font-bold">Security Audit Ledger</h1>
      <p className="text-sm text-slate-600">
        Read-only view over append-only security events via{' '}
        <code>GET /api/v1/admin/audit-logs</code>.
      </p>
    </div>
  );
}
