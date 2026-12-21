export default function AdminAbusePage() {
  return (
    <div className="max-w-4xl space-y-2">
      <h1 className="text-2xl font-bold">Abuse Reports</h1>
      <p className="text-sm text-slate-600">
        Manage abuse triage and device enforcement via <code>/api/v1/admin/abuse-reports</code>.
      </p>
    </div>
  );
}
