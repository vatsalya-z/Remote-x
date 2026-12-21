export default function DevicesPage() {
  return (
    <div className="max-w-4xl space-y-3">
      <h1 className="text-2xl font-bold">Registered Devices</h1>
      <p className="text-sm text-slate-600">
        Inspect owned devices, last-seen timestamps, Ed25519 key versions, and trigger remote device
        revocation backed by <code>/api/v1/devices</code>.
      </p>
    </div>
  );
}
