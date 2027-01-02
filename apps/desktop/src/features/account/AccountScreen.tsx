import { useEffect, useState, type FormEvent } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import {
  API_URL_UPDATED_EVENT,
  clearCustomApiUrlOverride,
  discoverLiveServerEndpoint,
  enrollTotpMfa,
  loginAccount,
  logoutAccount,
  registerAccount,
  requestPasswordReset,
  setApiBaseUrl,
  getApiBaseUrl,
  verifyTotpMfa,
} from '../../services/controlPlaneApi';
import type { AuthUserDto } from '../../types/desktop';

export function AccountScreen({
  user,
  accessToken,
  onSignedIn,
  onSignedOut,
}: {
  user: AuthUserDto | null;
  accessToken: string | null;
  onSignedIn: (
    user: AuthUserDto,
    accessToken: string,
    refreshToken?: string | null,
    expiresAt?: number | null,
  ) => void;
  onSignedOut: () => void;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [apiBaseUrl, setApiBaseUrlState] = useState(() => getApiBaseUrl());
  const [mfaFactorId, setMfaFactorId] = useState<string | null>(null);
  const [mfaUri, setMfaUri] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  useEffect(() => {
    const syncUrl = () => setApiBaseUrlState(getApiBaseUrl());
    window.addEventListener(API_URL_UPDATED_EVENT, syncUrl);
    return () => window.removeEventListener(API_URL_UPDATED_EVENT, syncUrl);
  }, []);

  const handleAutoDetect = async () => {
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      clearCustomApiUrlOverride();
      const found = await discoverLiveServerEndpoint({ force: true });
      if (!found) {
        setErrorMessage('Could not reach auto-discovery endpoint. Check internet connection.');
        return;
      }
      setApiBaseUrlState(found.apiBaseUrl);
      setStatusMessage(`Connected to latest RemoteX server: ${found.apiBaseUrl}`);
    } finally {
      setBusy(false);
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      if (mode === 'login') {
        const res = await loginAccount(email, password);
        if (res.session) {
          onSignedIn(
            res.user,
            res.session.accessToken,
            res.session.refreshToken,
            res.session.expiresAt,
          );
          setStatusMessage('Signed in via Supabase Auth.');
        }
      } else if (mode === 'register') {
        const res = await registerAccount(email, password, displayName);
        if (res.requiresEmailVerification || !res.session) {
          setStatusMessage(
            'Registration submitted. Check your inbox to complete email verification before logging in.',
          );
        } else {
          onSignedIn(
            res.user,
            res.session.accessToken,
            res.session.refreshToken,
            res.session.expiresAt,
          );
          setStatusMessage('Account registered and signed in.');
        }
      } else {
        await requestPasswordReset(email);
        setStatusMessage('If the account exists, a Supabase password reset email has been queued.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Authentication request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnrollMfa = async () => {
    if (!accessToken) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const enrolled = await enrollTotpMfa(accessToken);
      setMfaFactorId(enrolled.factorId);
      setMfaUri(enrolled.totpUri);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to enroll TOTP MFA.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyMfa = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken || !mfaFactorId) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      await verifyTotpMfa(accessToken, mfaFactorId, mfaCode);
      setStatusMessage('TOTP MFA verified and active.');
      setMfaFactorId(null);
      setMfaUri(null);
      setMfaCode('');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'MFA verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    if (!accessToken) return;
    setBusy(true);
    try {
      await logoutAccount(accessToken);
    } finally {
      setBusy(false);
      onSignedOut();
    }
  };

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Account &amp; Security</h1>
          <p className="page-subtitle">
            Supabase Auth authentication, email verification, password reset, and TOTP MFA.
          </p>
        </div>
        <span className={`badge ${user ? 'badge-ok' : 'badge-warn'}`}>
          {user ? 'Signed In' : 'Signed Out'}
        </span>
      </header>

      {errorMessage ? <NoticeBanner tone="err">{errorMessage}</NoticeBanner> : null}
      {statusMessage ? <NoticeBanner tone="info">{statusMessage}</NoticeBanner> : null}

      <section className="card" style={{ maxWidth: 560, marginBottom: 16 }}>
        <label style={{ display: 'block', fontSize: 12 }}>
          <strong>RemoteX Server API URL (Auto-Synced)</strong>
          <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            <input
              className="input-text"
              type="url"
              placeholder="Auto-detected on launch"
              value={apiBaseUrl}
              onChange={(e) => {
                setApiBaseUrlState(e.target.value);
                setApiBaseUrl(e.target.value, { manual: true });
              }}
              style={{ flex: 1, minWidth: 220 }}
            />
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handleAutoDetect()}
            >
              Auto-Detect Server
            </button>
          </div>
        </label>
        <p className="muted" style={{ fontSize: 11, marginTop: 6, marginBottom: 0 }}>
          RemoteX automatically discovers the live server URL on launch — no manual URL sharing
          needed.
        </p>
      </section>

      {user && accessToken ? (
        <section className="card" style={{ maxWidth: 560 }}>
          <h2 className="card-title">Authenticated Profile</h2>
          <p style={{ fontSize: 14, margin: '6px 0' }}>
            <strong>{user.displayName}</strong> ({user.email})
          </p>
          <p className="muted" style={{ fontSize: 12 }}>
            Email verified: {user.emailVerified ? 'Yes' : 'Pending'} &bull; MFA TOTP:{' '}
            {user.mfaEnabled ? 'Enabled' : 'Not enrolled'}
          </p>
          <div className="row-actions">
            <button
              type="button"
              className="btn"
              onClick={() => void handleEnrollMfa()}
              disabled={busy}
            >
              Enroll TOTP MFA
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void handleLogout()}
              disabled={busy}
            >
              Sign Out
            </button>
          </div>
          {mfaFactorId && mfaUri ? (
            <form onSubmit={handleVerifyMfa} style={{ marginTop: 14 }}>
              <p className="muted" style={{ fontSize: 12 }}>
                Scan or paste this otpauth URI into your authenticator app: <code>{mfaUri}</code>
              </p>
              <input
                className="input-text"
                type="text"
                placeholder="6-digit TOTP code"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
              />
              <div className="row-actions">
                <button type="submit" className="btn btn-primary" disabled={busy}>
                  Verify TOTP Code
                </button>
              </div>
            </form>
          ) : null}
        </section>
      ) : (
        <section className="card" style={{ maxWidth: 520 }}>
          <div className="row-actions" style={{ marginTop: 0, marginBottom: 14 }}>
            <button
              type="button"
              className={`btn ${mode === 'login' ? 'btn-primary' : ''}`}
              onClick={() => setMode('login')}
            >
              Login
            </button>
            <button
              type="button"
              className={`btn ${mode === 'register' ? 'btn-primary' : ''}`}
              onClick={() => setMode('register')}
            >
              Register
            </button>
            <button
              type="button"
              className={`btn ${mode === 'reset' ? 'btn-primary' : ''}`}
              onClick={() => setMode('reset')}
            >
              Reset Password
            </button>
          </div>

          <form onSubmit={handleAuthSubmit}>
            {mode === 'register' ? (
              <div style={{ marginBottom: 10 }}>
                <label htmlFor="auth-name" style={{ display: 'block', fontSize: 13 }}>
                  Display Name
                </label>
                <input
                  id="auth-name"
                  className="input-text"
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </div>
            ) : null}

            <div style={{ marginBottom: 10 }}>
              <label htmlFor="auth-email" style={{ display: 'block', fontSize: 13 }}>
                Email Address
              </label>
              <input
                id="auth-email"
                name="email"
                autoComplete="email"
                className="input-text"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {mode !== 'reset' ? (
              <div style={{ marginBottom: 10 }}>
                <label htmlFor="auth-password" style={{ display: 'block', fontSize: 13 }}>
                  Password
                </label>
                <input
                  id="auth-password"
                  name="password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="input-text"
                  type="password"
                  required
                  minLength={mode === 'register' ? 10 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                {mode === 'register' ? (
                  <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
                    Minimum 10 characters required.
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="row-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Send Reset Link'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
