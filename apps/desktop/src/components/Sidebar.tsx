import type { ReactNode } from 'react';
import type { DesktopRoute } from '../types/desktop';

interface SidebarProps {
  activeRoute: DesktopRoute;
  onNavigate: (route: DesktopRoute) => void;
  appVersion: string;
  runtimeMode: string;
}

const PRIMARY_NAV: Array<{ id: DesktopRoute; label: string; icon: ReactNode }> = [
  {
    id: 'welcome',
    label: 'Home',
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 10.5L12 3l9 7.5V20a1.5 1.5 0 0 1-1.5 1.5h-4.5v-6h-6v6H4.5A1.5 1.5 0 0 1 3 20z" />
      </svg>
    ),
  },
  {
    id: 'dashboard',
    label: 'Devices',
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
        <path d="M8.5 20h7M12 16.5V20" />
      </svg>
    ),
  },
  {
    id: 'history',
    label: 'Sessions',
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5V12l3.2 2" />
      </svg>
    ),
  },
  {
    id: 'address-book',
    label: 'Contacts',
    icon: (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M16 20v-1.8a3.8 3.8 0 0 0-3.8-3.8H6.8A3.8 3.8 0 0 0 3 18.2V20" />
        <circle cx="9.5" cy="7.5" r="3.5" />
        <path d="M21 20v-1.6a3.5 3.5 0 0 0-2.6-3.4M15.8 4.2a3.5 3.5 0 0 1 0 6.6" />
      </svg>
    ),
  },
];

const SETTINGS_NAV: { id: DesktopRoute; label: string; icon: ReactNode } = {
  id: 'settings',
  label: 'Settings',
  icon: (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.4 1.09H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  ),
};

export function Sidebar({ activeRoute, onNavigate, appVersion, runtimeMode }: SidebarProps) {
  const isHomeActive = activeRoute === 'welcome' || activeRoute === 'connect';
  const isDevicesActive = activeRoute === 'dashboard';
  const isSettingsActive =
    activeRoute === 'settings' || activeRoute === 'diagnostics' || activeRoute === 'about';

  return (
    <aside className="sidebar" aria-label="Primary navigation">
      <div>
        <div className="brand-header">
          <div className="brand-mark" aria-hidden="true">
            RX
          </div>
          <div>
            <p className="brand-title">RemoteX</p>
            <p className="brand-subtitle">
              {runtimeMode === 'tauri' ? 'Remote Desktop' : `v${appVersion} Preview`}
            </p>
          </div>
        </div>

        <nav className="nav-list">
          {PRIMARY_NAV.map((item) => {
            const active =
              item.id === 'welcome'
                ? isHomeActive
                : item.id === 'dashboard'
                  ? isDevicesActive
                  : activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
              >
                <span aria-hidden="true" style={{ display: 'inline-flex' }}>
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="nav-divider" role="separator" />

          <button
            type="button"
            className={`nav-item ${isSettingsActive ? 'active' : ''}`}
            aria-current={isSettingsActive ? 'page' : undefined}
            onClick={() => onNavigate(SETTINGS_NAV.id)}
          >
            <span aria-hidden="true" style={{ display: 'inline-flex' }}>
              {SETTINGS_NAV.icon}
            </span>
            <span>{SETTINGS_NAV.label}</span>
          </button>
        </nav>
      </div>

      <div className="rx-pro-card">
        <span className="rx-pro-crown" aria-hidden="true">
          <svg width="26" height="22" viewBox="0 0 28 24" fill="none">
            <path
              d="M3 18L1.5 6.5L8.5 11.5L14 4L19.5 11.5L26.5 6.5L25 18H3Z"
              fill="#F5B301"
              stroke="#E59E00"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
            <rect x="3" y="19.2" width="22" height="2.8" rx="1.4" fill="#F5B301" />
            <circle cx="14" cy="3" r="1.8" fill="#FACC15" />
            <circle cx="2" cy="5.5" r="1.5" fill="#FACC15" />
            <circle cx="26" cy="5.5" r="1.5" fill="#FACC15" />
          </svg>
        </span>
        <p className="rx-pro-title">RemoteX Pro</p>
        <p className="rx-pro-desc">Unlock advanced features for teams &amp; business.</p>
        <button type="button" className="rx-pro-btn" onClick={() => onNavigate('about')}>
          <span>Upgrade Now</span>
          <span aria-hidden="true">&rarr;</span>
        </button>
      </div>
    </aside>
  );
}
