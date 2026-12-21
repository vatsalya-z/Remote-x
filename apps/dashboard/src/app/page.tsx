'use client';

import { useState, type FormEvent } from 'react';
import { dashboardApi } from '../lib/api';

export default function DashboardOverviewPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const loadSummaryForToken = async (accessToken: string) => {
    const [me, devices, sub] = await Promise.all([
      dashboardApi<{ email: string; displayName: string; mfaEnabled: boolean }>('/account/me', {
        token: accessToken,
      }),
      dashboardApi<{ items: Array<{ deviceUuid: string }> }>('/devices', { token: accessToken }),
      dashboardApi<{ planCode: string; status: string }>('/billing/subscription', {
        token: accessToken,
      }),
    ]);
    setSummary(
      `Signed in as ${me.displayName} (${me.email}) • Devices: ${devices.items.length} • Plan: ${sub.planCode} (${sub.status}) • MFA: ${me.mfaEnabled ? 'Enabled' : 'Disabled'}`,
    );
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setLoginError(null);
    setTokenError(null);
    setSummary(null);
    try {
      const loginRes = await dashboardApi<{
        session: { accessToken: string } | null;
      }>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      const accessToken = loginRes.session?.accessToken;
      if (!accessToken) {
        throw new Error('Sign-in did not return an active access token.');
      }
      setToken(accessToken);
      await loadSummaryForToken(accessToken);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleTokenSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setLoginError(null);
    setTokenError(null);
    setSummary(null);
    try {
      await loadSummaryForToken(token);
    } catch (err) {
      setTokenError(err instanceof Error ? err.message : 'Unable to fetch authenticated overview.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <h1 className="text-2xl font-bold">Account Overview</h1>
      <p className="text-sm text-slate-600">
        All dashboard views authenticate server-side against <code>/api/v1</code> via Bearer JWT
        (never trusting frontend claims or shipping secret keys).
      </p>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          Sign In with Email &amp; Password
        </h2>
        <form onSubmit={(e) => void handleLogin(e)} className="grid gap-3 md:grid-cols-3">
          <input
            id="dash-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            aria-label="Email address"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            id="dash-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            minLength={8}
            aria-label="Password"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Signing in...' : 'Sign In & Load Summary'}
          </button>
        </form>
        {loginError ? (
          <p role="alert" className="text-sm text-red-600">
            {loginError}
          </p>
        ) : null}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <label htmlFor="dash-jwt" className="block text-sm font-medium text-slate-700">
          Session Access Token (from Supabase Auth sign-in)
        </label>
        <form onSubmit={(e) => void handleTokenSubmit(e)} className="flex gap-2">
          <input
            id="dash-jwt"
            name="accessToken"
            type="password"
            autoComplete="off"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Paste Bearer JWT..."
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 disabled:opacity-50"
          >
            Load Account Summary
          </button>
        </form>
        {tokenError ? (
          <p role="alert" className="text-sm text-red-600">
            {tokenError}
          </p>
        ) : null}
        {summary ? <p className="text-sm text-emerald-700">{summary}</p> : null}
      </div>
    </div>
  );
}
