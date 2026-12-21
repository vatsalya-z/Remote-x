import { useState } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import { getApiBaseUrl, setApiBaseUrl } from '../../services/controlPlaneApi';
import { checkBackendHealth } from '../../services/tauriBridge';
import type { ApiHealthResponse, SystemInfoDto, ThemeMode } from '../../types/desktop';

export function SettingsScreen({
  theme,
  onSetTheme,
  systemInfo,
}: {
  theme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  systemInfo: SystemInfoDto;
}) {
  const [apiUrl, setApiUrl] = useState(() => getApiBaseUrl());
  const [checking, setChecking] = useState(false);
  const [health, setHealth] = useState<ApiHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const runHealthCheck = async () => {
    setChecking(true);
    setHealth(null);
    setHealthError(null);
    try {
      const data = await checkBackendHealth(apiUrl);
      setHealth(data);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach backend API.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-subtitle">
            Appearance preferences, backend health probe, and OS permission transparency.
          </p>
        </div>
      </header>

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">Appearance</h2>
          <p className="muted" style={{ fontSize: 13 }}>
            Light theme is the RemoteX default; dark mode is available as an optional preference.
          </p>
          <div className="row-actions">
            <button
              type="button"
              className={`btn ${theme === 'light' ? 'btn-primary' : ''}`}
              onClick={() => onSetTheme('light')}
            >
              Light Theme
            </button>
            <button
              type="button"
              className={`btn ${theme === 'dark' ? 'btn-primary' : ''}`}
              onClick={() => onSetTheme('dark')}
            >
              Dark Theme
            </button>
          </div>
        </section>

        <section className="card">
          <h2 className="card-title">Backend Health Check (Optional)</h2>
          <label htmlFor="api-base-url" style={{ display: 'block', marginBottom: 6, fontSize: 13 }}>
            NestJS API Base URL
          </label>
          <input
            id="api-base-url"
            className="input-text"
            style={{ fontSize: 13 }}
            value={apiUrl}
            onChange={(e) => {
              setApiUrl(e.target.value);
              setApiBaseUrl(e.target.value);
            }}
          />
          <div className="row-actions">
            <button type="button" className="btn" onClick={runHealthCheck} disabled={checking}>
              {checking ? 'Checking...' : 'Check /api/v1/health'}
            </button>
          </div>
          {health ? (
            <div className="banner banner-ok" style={{ marginTop: 12, marginBottom: 0 }}>
              API <strong>{health.status}</strong> (v{health.version}, env: {health.environment}) —
              Supabase reachable: {String(health.database.reachable)}, schemaApplied:{' '}
              {String(health.database.schemaApplied)}
            </div>
          ) : null}
          {healthError ? (
            <div className="banner banner-err" style={{ marginTop: 12, marginBottom: 0 }}>
              {healthError}
            </div>
          ) : null}
        </section>
      </div>

      <NoticeBanner tone="info">
        <strong>Security Policy:</strong> Desktop clients never embed Supabase secret keys, never
        silently request OS permissions, and never expose shell execution commands. Active OS
        adapter: <code>{systemInfo.platformCapabilities.adapterName}</code>.
      </NoticeBanner>
    </div>
  );
}
