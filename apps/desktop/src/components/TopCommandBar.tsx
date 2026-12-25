import { useEffect, useRef, useState } from 'react';
import type {
  DesktopRoute,
  PreviewDeviceIdentityDto,
  SessionRuntimeSnapshotDto,
  ThemeMode,
} from '../types/desktop';

interface TopCommandBarProps {
  onNavigate: (route: DesktopRoute) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  snapshot: SessionRuntimeSnapshotDto | null;
  identity: PreviewDeviceIdentityDto | null;
  signedInLabel: string | null;
  signedInEmail: string | null;
  isNative: boolean;
  pendingRequestCount: number;
}

export function TopCommandBar({
  onNavigate,
  theme,
  onToggleTheme,
  snapshot,
  identity,
  signedInLabel,
  signedInEmail,
  isNative,
  pendingRequestCount,
}: TopCommandBarProps) {
  const [openMenu, setOpenMenu] = useState<'status' | 'notif' | 'profile' | null>(null);
  const barRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const signalingState = snapshot?.signalingState ?? (isNative ? 'disconnected' : 'preview');
  const isRevoked = identity?.status === 'revoked';
  const dotClass = isRevoked
    ? 'revoked'
    : signalingState === 'online'
      ? 'online'
      : signalingState === 'connecting' || signalingState === 'reconnecting'
        ? 'connecting'
        : '';

  const statusText = isRevoked
    ? 'Revoked'
    : signalingState === 'online'
      ? 'Online'
      : signalingState === 'connecting' || signalingState === 'reconnecting'
        ? 'Connecting'
        : isNative
          ? 'Offline'
          : 'Preview';

  const avatarInitial = (signedInLabel || signedInEmail || 'R').trim().charAt(0).toUpperCase();
  const hasActiveSession = snapshot !== null && snapshot.sessionState === 'active';

  const go = (route: DesktopRoute) => {
    setOpenMenu(null);
    onNavigate(route);
  };

  return (
    <header ref={barRef} className="rx-utility-bar">
      <div className="rx-utility-left">
        {hasActiveSession && snapshot ? (
          <button
            type="button"
            className="pill-status"
            onClick={() => go(snapshot.role === 'viewer' ? 'connect' : 'dashboard')}
          >
            <span className="status-dot online" />
            <span>
              {snapshot.role === 'host' ? 'Host Session Active' : 'Remote Session Active'}
              {snapshot.visualSas ? ` • ${snapshot.visualSas}` : ''}
            </span>
          </button>
        ) : null}
      </div>

      <div className="rx-utility-right">
        {/* Status Pill */}
        <div className="rx-popover-wrap">
          <button
            type="button"
            className="pill-status"
            aria-expanded={openMenu === 'status'}
            aria-haspopup="menu"
            onClick={() => setOpenMenu((cur) => (cur === 'status' ? null : 'status'))}
            title="Connection status"
          >
            <span className={`status-dot ${dotClass}`} />
            <span>{statusText}</span>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
              style={{ color: 'var(--text-muted)' }}
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

          {openMenu === 'status' ? (
            <div className="rx-popover" role="menu">
              <div className="rx-popover-meta">
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Device Status: {statusText}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                  {signalingState === 'online'
                    ? 'Connected and ready to receive sessions.'
                    : 'Sign in and go online to accept incoming requests.'}
                </div>
              </div>
              <button
                type="button"
                role="menuitem"
                className="rx-popover-item"
                onClick={() => go('dashboard')}
              >
                <span>Manage Devices &amp; Go Online</span>
                <span aria-hidden="true">&rarr;</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="rx-popover-item"
                onClick={() => go('settings')}
              >
                <span>Server &amp; App Settings</span>
                <span aria-hidden="true">&rarr;</span>
              </button>
            </div>
          ) : null}
        </div>

        {/* Notifications Bell */}
        <div className="rx-popover-wrap">
          <button
            type="button"
            className="rx-bell-btn"
            aria-label="Notifications"
            aria-expanded={openMenu === 'notif'}
            aria-haspopup="menu"
            onClick={() => setOpenMenu((cur) => (cur === 'notif' ? null : 'notif'))}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {pendingRequestCount > 0 || isRevoked ? (
              <span className="rx-bell-dot" aria-hidden="true" />
            ) : null}
          </button>

          {openMenu === 'notif' ? (
            <div className="rx-popover" role="menu">
              <div className="rx-popover-meta">
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Notifications
                </div>
              </div>
              {pendingRequestCount > 0 ? (
                <button
                  type="button"
                  role="menuitem"
                  className="rx-popover-item"
                  onClick={() => go('dashboard')}
                >
                  <span>{pendingRequestCount} incoming connection request(s)</span>
                  <span style={{ color: 'var(--accent)', fontWeight: 700 }}>Review</span>
                </button>
              ) : isRevoked ? (
                <button
                  type="button"
                  role="menuitem"
                  className="rx-popover-item"
                  onClick={() => go('dashboard')}
                >
                  <span>Device ID revoked — re-provision required</span>
                  <span style={{ color: 'var(--accent)', fontWeight: 700 }}>Fix</span>
                </button>
              ) : (
                <div style={{ padding: '10px 11px', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  You&rsquo;re all caught up. No pending requests.
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* User Avatar Menu */}
        <div className="rx-popover-wrap">
          <button
            type="button"
            className="rx-avatar-trigger"
            aria-label="Account menu"
            aria-expanded={openMenu === 'profile'}
            aria-haspopup="menu"
            onClick={() => setOpenMenu((cur) => (cur === 'profile' ? null : 'profile'))}
          >
            <span className="rx-avatar-circle">{avatarInitial}</span>
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>

          {openMenu === 'profile' ? (
            <div className="rx-popover" role="menu">
              <div className="rx-popover-meta">
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {signedInLabel || 'Not signed in'}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 1 }}>
                  {signedInEmail || 'Sign in to sync devices & history'}
                </div>
              </div>
              <button
                type="button"
                role="menuitem"
                className="rx-popover-item"
                onClick={() => go('account')}
              >
                <span>Account &amp; Sign In</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="rx-popover-item"
                onClick={() => go('diagnostics')}
              >
                <span>Health &amp; Diagnostics</span>
              </button>
              <button
                type="button"
                role="menuitem"
                aria-label="Toggle color theme"
                className="rx-popover-item"
                onClick={() => {
                  onToggleTheme();
                  setOpenMenu(null);
                }}
              >
                <span>{theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="rx-popover-item"
                onClick={() => go('about')}
              >
                <span>About RemoteX</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}
