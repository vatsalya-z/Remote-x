import { useState, type FormEvent } from 'react';
import type { DesktopRoute, SessionRuntimeSnapshotDto, ThemeMode } from '../types/desktop';

interface TopCommandBarProps {
  activeRoute: DesktopRoute;
  onNavigate: (route: DesktopRoute) => void;
  onQuickConnect: (deviceId: string) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  snapshot: SessionRuntimeSnapshotDto | null;
  signedInLabel: string | null;
  isNative: boolean;
}

export function TopCommandBar({
  activeRoute,
  onNavigate,
  onQuickConnect,
  theme,
  onToggleTheme,
  snapshot,
  signedInLabel,
  isNative,
}: TopCommandBarProps) {
  const [address, setAddress] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = address.trim();
    if (!cleaned) {
      onNavigate('connect');
      return;
    }
    onQuickConnect(cleaned);
    setAddress('');
  };

  const signalingState = snapshot?.signalingState ?? (isNative ? 'disconnected' : 'preview');
  const dotClass =
    signalingState === 'online'
      ? 'online'
      : signalingState === 'connecting' || signalingState === 'reconnecting'
        ? 'connecting'
        : '';
  const hasActiveSession = snapshot !== null && snapshot.sessionState !== 'idle';

  return (
    <header className="topbar">
      <div className="topbar-row">
        <div className="topbar-brand">
          <div className="brand-mark" aria-hidden="true">
            RX
          </div>
          <span
            className={`status-dot ${dotClass}`}
            title={`Signaling: ${signalingState}`}
            aria-label={`Signaling ${signalingState}`}
          />
        </div>

        <form className="omnibox" onSubmit={handleSubmit} role="search">
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            style={{ color: 'var(--text-muted)', flexShrink: 0 }}
            aria-hidden="true"
          >
            <rect x="2" y="3" width="20" height="14" rx="2" />
            <path d="M8 21h8M12 17v4" />
          </svg>
          <input
            type="text"
            className="omnibox-input"
            inputMode="numeric"
            aria-label="Quick remote address"
            placeholder="Enter Remote Address (e.g. 482 910 334)"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
          <button
            type="submit"
            className="omnibox-go"
            title="Connect to remote address"
            aria-label="Quick Connect"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              aria-hidden="true"
            >
              <path d="M5 12h14M13 5l7 7-7 7" />
            </svg>
          </button>
        </form>

        <div className="topbar-actions">
          <button
            type="button"
            className="pill-status"
            onClick={() => onNavigate(signedInLabel ? 'dashboard' : 'account')}
            title="Account and signaling status"
          >
            <span className={`status-dot ${dotClass}`} />
            <span>
              {signedInLabel
                ? signalingState === 'online'
                  ? 'Online'
                  : signedInLabel
                : isNative
                  ? 'Sign In'
                  : 'Preview'}
            </span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            aria-label="Toggle color theme"
          >
            {theme === 'dark' ? (
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
              </svg>
            ) : (
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => onNavigate('connect')}
            title="New remote session"
            aria-label="New session tab"
          >
            <svg
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      </div>

      <div className="session-tabs" role="tablist" aria-label="Workspace tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeRoute === 'welcome'}
          className={`session-tab ${activeRoute === 'welcome' ? 'active' : ''}`}
          onClick={() => onNavigate('welcome')}
        >
          Home
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeRoute === 'dashboard'}
          className={`session-tab ${activeRoute === 'dashboard' ? 'active' : ''}`}
          onClick={() => onNavigate('dashboard')}
        >
          Dashboard
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeRoute === 'connect'}
          className={`session-tab ${activeRoute === 'connect' ? 'active' : ''}`}
          onClick={() => onNavigate('connect')}
        >
          {hasActiveSession && snapshot ? (
            <>
              <span className="status-dot online" />
              <span>
                {snapshot.role === 'host' ? 'Host Session' : 'Remote Session'}
                {snapshot.visualSas ? ` • ${snapshot.visualSas}` : ''}
              </span>
            </>
          ) : (
            <span>New Session</span>
          )}
        </button>
      </div>
    </header>
  );
}
