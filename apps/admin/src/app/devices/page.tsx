'use client';

import { useState } from 'react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export default function AdminDevicesPage() {
  const [token, setToken] = useState('');
  const [deviceUuid, setDeviceUuid] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  const revoke = async () => {
    if (!confirmed || !deviceUuid.trim()) return;
    const res = await fetch(`${API_BASE}/admin/devices/${encodeURIComponent(deviceUuid)}/revoke`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const text = await res.text();
    setResult(`HTTP ${res.status}: ${text}`);
  };

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-2xl font-bold">Emergency Device Revocation</h1>
      <p className="text-sm text-slate-600">
        Sensitive action: requires explicit operator confirmation, logs to immutable{' '}
        <code>audit_logs</code>, and kicks active sessions immediately.
      </p>
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <input
          type="password"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          placeholder="Operator MFA JWT"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <input
          type="text"
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          placeholder="Target Device UUID"
          value={deviceUuid}
          onChange={(e) => setDeviceUuid(e.target.value)}
        />
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          I confirm this device revocation is authorized and logged.
        </label>
        <button
          type="button"
          disabled={!confirmed}
          className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
          onClick={() => void revoke()}
        >
          Revoke Device
        </button>
        {result ? <p className="text-xs text-slate-700">{result}</p> : null}
      </div>
    </div>
  );
}
