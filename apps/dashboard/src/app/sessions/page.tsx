export default function SessionsPage() {
  return (
    <div className="max-w-4xl space-y-3">
      <h1 className="text-2xl font-bold">Session History</h1>
      <p className="text-sm text-slate-600">
        Metadata-only session audit history (status, duration, peer handle, termination reason) via{' '}
        <code>GET /api/v1/sessions</code>.
      </p>
    </div>
  );
}
