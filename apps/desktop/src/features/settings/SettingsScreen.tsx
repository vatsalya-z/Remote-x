import { useEffect, useState } from 'react';
import { CapabilityMatrix } from '../../components/CapabilityMatrix';
import { NoticeBanner } from '../../components/NoticeBanner';
import {
  API_URL_UPDATED_EVENT,
  clearCustomApiUrlOverride,
  discoverLiveServerEndpoint,
  getApiBaseUrl,
  setApiBaseUrl,
} from '../../services/controlPlaneApi';
import { checkBackendHealth } from '../../services/tauriBridge';
import type {
  ApiHealthResponse,
  DesktopRoute,
  SystemInfoDto,
  ThemeMode,
} from '../../types/desktop';

export function SettingsScreen({
  theme,
  onSetTheme,
  systemInfo,
  onNavigate,
}: {
  theme: ThemeMode;
  onSetTheme: (theme: ThemeMode) => void;
  systemInfo: SystemInfoDto;
  onNavigate?: (route: DesktopRoute) => void;
}) {
  const [apiUrl, setApiUrl] = useState(() => getApiBaseUrl());
  const [checking, setChecking] = useState(false);
  const [health, setHealth] = useState<ApiHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  useEffect(() => {
    const syncUrl = () => setApiUrl(getApiBaseUrl());
    window.addEventListener(API_URL_UPDATED_EVENT, syncUrl);
    return () => window.removeEventListener(API_URL_UPDATED_EVENT, syncUrl);
  }, []);

  const handleAutoDetect = async () => {
    setChecking(true);
    setHealth(null);
    setHealthError(null);
    try {
      clearCustomApiUrlOverride();
      const found = await discoverLiveServerEndpoint({ force: true });
      if (!found) {
        setHealthError('Could not reach auto-discovery endpoint.');
        return;
      }
      setApiUrl(found.apiBaseUrl);
      const data = await checkBackendHealth(found.apiBaseUrl);
      setHealth(data);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Unable to reach discovered server.');
    } finally {
      setChecking(false);
    }
  };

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
            Appearance preferences, server health check, diagnostics, and platform capabilities.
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
              setApiBaseUrl(e.target.value, { manual: true });
            }}
          />
          <div className="row-actions">
            <button type="button" className="btn" onClick={runHealthCheck} disabled={checking}>
              {checking ? 'Checking...' : 'Check /api/v1/health'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void handleAutoDetect()}
              disabled={checking}
            >
              Auto-Detect Server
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

      {onNavigate ? (
        <div className="grid-2">
          <section className="card">
            <h2 className="card-title">Account &amp; Security</h2>
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Sign in, manage your profile, or enable TOTP two-factor authentication.
            </p>
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => onNavigate('account')}>
                Open Account &amp; MFA
              </button>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title">Health, Diagnostics &amp; Info</h2>
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              Inspect observed system metrics, troubleshooting assistant, and app version details.
            </p>
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => onNavigate('diagnostics')}>
                Health &amp; AI Diagnostics
              </button>
              <button type="button" className="btn" onClick={() => onNavigate('about')}>
                About RemoteX
              </button>
            </div>
          </section>
        </div>
      ) : null}

      <NoticeBanner tone="info">
        <strong>Security Policy:</strong> Desktop clients never embed Supabase secret keys, never
        silently request OS permissions, and never expose shell execution commands. Active OS
        adapter: <code>{systemInfo.platformCapabilities.adapterName}</code>.
      </NoticeBanner>

      <CapabilityMatrix capabilities={systemInfo.platformCapabilities} />
    </div>
  );
}
