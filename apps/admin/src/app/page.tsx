'use client';

import { useState } from 'react';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export default function AdminOverviewPage() {
  const [token, setToken] = useState('');
  const [overview, setOverview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchOverview = async () => {
    setError(null);
    setOverview(null);
    try {
      const res = await fetch(`${API_BASE}/admin/overview`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(String(json.detail ?? json.message ?? `HTTP ${res.status}`));
      }
      setOverview(JSON.stringify(json, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin verification failed.');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-2xl font-bold">Internal Operations Overview</h1>
      <p className="text-sm text-slate-600">
        Access requires server-verified Supabase Auth JWT + verified TOTP MFA + membership in{' '}
        <code>ADMIN_USER_EMAILS</code>. Never uses browser-side service-role keys.
      </p>
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <label htmlFor="admin-jwt" className="block text-sm font-medium">
          Operator MFA-Verified Access Token
        </label>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void fetchOverview();
          }}
          className="flex gap-2"
        >
          <input
            id="admin-jwt"
            name="accessToken"
            type="password"
            autoComplete="off"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Bearer JWT..."
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Verify &amp; Load Health
          </button>
        </form>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        {overview ? (
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">
            {overview}
          </pre>
        ) : null}
      </div>
    </div>
  );
}
