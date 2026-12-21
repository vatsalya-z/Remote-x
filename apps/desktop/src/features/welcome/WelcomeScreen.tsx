import { useEffect, useMemo, useState } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import { fetchAddressBook, fetchSessionHistory } from '../../services/controlPlaneApi';
import type {
  AddressBookEntryDto,
  DesktopRoute,
  PreviewDeviceIdentityDto,
  SessionHistoryItemDto,
  SessionRuntimeSnapshotDto,
  SystemInfoDto,
} from '../../types/desktop';

type HubTab = 'overview' | 'favorites' | 'recent' | 'registered';
type ViewMode = 'grid' | 'list';

interface HubDeviceTile {
  id: string;
  formattedId: string;
  label: string;
  subtitle: string;
  online: boolean;
  source: 'address-book' | 'recent' | 'registered';
}

const FAVORITES_KEY = 'remotex.favorites';
const VIEW_MODE_KEY = 'remotex.hubViewMode';

const AURORA_GRADIENTS = [
  'radial-gradient(circle at 20% 20%, rgba(99,130,255,0.85), transparent 55%), radial-gradient(circle at 80% 75%, rgba(34,211,238,0.72), transparent 55%), linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)',
  'radial-gradient(circle at 75% 25%, rgba(168,85,247,0.82), transparent 55%), radial-gradient(circle at 25% 80%, rgba(56,189,248,0.68), transparent 55%), linear-gradient(135deg, #111827 0%, #311042 100%)',
  'radial-gradient(circle at 25% 75%, rgba(16,185,129,0.78), transparent 55%), radial-gradient(circle at 80% 25%, rgba(59,130,246,0.74), transparent 55%), linear-gradient(135deg, #0c1f24 0%, #132247 100%)',
  'radial-gradient(circle at 30% 20%, rgba(244,114,182,0.76), transparent 52%), radial-gradient(circle at 78% 80%, rgba(99,102,241,0.78), transparent 56%), linear-gradient(135deg, #18142b 0%, #1e293b 100%)',
  'radial-gradient(circle at 70% 25%, rgba(245,158,11,0.72), transparent 52%), radial-gradient(circle at 22% 82%, rgba(236,72,153,0.66), transparent 56%), linear-gradient(135deg, #1f1721 0%, #241936 100%)',
  'radial-gradient(circle at 20% 30%, rgba(34,211,238,0.8), transparent 54%), radial-gradient(circle at 82% 72%, rgba(129,140,248,0.72), transparent 54%), linear-gradient(135deg, #0d1a26 0%, #1a1f3c 100%)',
];

function formatNineDigit(raw: string): string {
  const digits = raw.replace(/\s+/g, '');
  if (/^\d{9}$/.test(digits)) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return raw;
}

function auroraForId(raw: string): string {
  let sum = 0;
  for (let i = 0; i < raw.length; i += 1) {
    sum += raw.charCodeAt(i);
  }
  return AURORA_GRADIENTS[sum % AURORA_GRADIENTS.length] ?? AURORA_GRADIENTS[0]!;
}

function loadFavorites(): Set<string> {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr)
      ? new Set(arr.filter((v): v is string => typeof v === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

export function WelcomeScreen({
  systemInfo,
  deviceIdentity,
  accessToken,
  snapshot,
  onNavigate,
  onConnectDevice,
}: {
  systemInfo: SystemInfoDto;
  deviceIdentity?: PreviewDeviceIdentityDto | null;
  accessToken?: string | null;
  snapshot?: SessionRuntimeSnapshotDto | null;
  onNavigate: (route: DesktopRoute) => void;
  onConnectDevice?: (deviceId: string) => void;
}) {
  const isNative = systemInfo.runtimeMode === 'tauri';
  const [hubTab, setHubTab] = useState<HubTab>('overview');
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    try {
      return window.localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [favorites, setFavorites] = useState<Set<string>>(() => loadFavorites());
  const [copied, setCopied] = useState(false);
  const [addressBook, setAddressBook] = useState<AddressBookEntryDto[]>([]);
  const [history, setHistory] = useState<SessionHistoryItemDto[]>([]);

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // Ignore storage failures.
    }
  }, [viewMode]);

  useEffect(() => {
    if (!accessToken) {
      setAddressBook([]);
      setHistory([]);
      return;
    }
    let cancelled = false;
    void fetchAddressBook(accessToken, '')
      .then((res) => {
        if (!cancelled) setAddressBook(res.items);
      })
      .catch(() => {});
    void fetchSessionHistory(accessToken)
      .then((res) => {
        if (!cancelled) setHistory(res.items);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  const toggleFavorite = (rawDigits: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(rawDigits)) {
        next.delete(rawDigits);
      } else {
        next.add(rawDigits);
      }
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage failures.
      }
      return next;
    });
  };

  const handleCopyId = () => {
    const id = deviceIdentity?.formattedDeviceId;
    if (!id || id.includes('-')) return;
    void navigator.clipboard?.writeText(id.replace(/\s+/g, '')).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const localDigits = deviceIdentity?.previewDeviceId.replace(/\s+/g, '') ?? '';

  const tiles = useMemo(() => {
    const map = new Map<string, HubDeviceTile>();

    for (const ab of addressBook) {
      const d = ab.targetPublicDeviceId.replace(/\s+/g, '');
      map.set(d, {
        id: d,
        formattedId: formatNineDigit(d),
        label: ab.alias,
        subtitle: ab.presenceState === 'online' ? 'Online • Saved' : `${ab.presenceState} • Saved`,
        online: ab.presenceState === 'online',
        source: 'address-book',
      });
    }

    for (const s of history) {
      const hostD = s.hostPublicDeviceId.replace(/\s+/g, '');
      const viewerD = s.viewerPublicDeviceId.replace(/\s+/g, '');
      const peerD = localDigits && hostD === localDigits ? viewerD : hostD;
      if (!peerD || peerD === localDigits) continue;
      if (!map.has(peerD)) {
        map.set(peerD, {
          id: peerD,
          formattedId: formatNineDigit(peerD),
          label: 'Recent Peer',
          subtitle: new Date(s.startedAt).toLocaleDateString(),
          online: false,
          source: 'recent',
        });
      }
    }

    for (const rd of snapshot?.registeredDevices ?? []) {
      const d = rd.publicDeviceId.replace(/\s+/g, '');
      if (!d || d === localDigits || rd.isRevoked) continue;
      if (!map.has(d)) {
        map.set(d, {
          id: d,
          formattedId: formatNineDigit(d),
          label: rd.deviceName,
          subtitle: 'Registered on account',
          online: false,
          source: 'registered',
        });
      }
    }

    return Array.from(map.values());
  }, [addressBook, history, localDigits, snapshot?.registeredDevices]);

  const visibleTiles = useMemo(() => {
    if (hubTab === 'favorites') return tiles.filter((t) => favorites.has(t.id));
    if (hubTab === 'recent')
      return tiles.filter(
        (t) =>
          t.source === 'recent' ||
          history.some(
            (h) =>
              h.hostPublicDeviceId.replace(/\s+/g, '') === t.id ||
              h.viewerPublicDeviceId.replace(/\s+/g, '') === t.id,
          ),
      );
    if (hubTab === 'registered') {
      return (snapshot?.registeredDevices ?? [])
        .filter((d) => !d.isRevoked)
        .map((d) => {
          const digits = d.publicDeviceId.replace(/\s+/g, '');
          return {
            id: digits,
            formattedId: formatNineDigit(digits),
            label: d.deviceName,
            subtitle: digits === localDigits ? 'This Device' : 'Account Device',
            online: digits === localDigits && snapshot?.signalingState === 'online',
            source: 'registered' as const,
          };
        });
    }
    return tiles;
  }, [
    favorites,
    history,
    hubTab,
    localDigits,
    snapshot?.registeredDevices,
    snapshot?.signalingState,
    tiles,
  ]);

  const connectTo = (deviceId: string) => {
    if (onConnectDevice) {
      onConnectDevice(deviceId);
    } else {
      onNavigate('connect');
    }
  };

  const signalingOnline = snapshot?.signalingState === 'online';

  return (
    <div>
      <header className="page-header" style={{ marginBottom: 14 }}>
        <div>
          <h1 className="page-title">Welcome to RemoteX</h1>
          <p className="page-subtitle">
            Encrypted cross-platform remote desktop workspace ({systemInfo.os} &bull;{' '}
            {systemInfo.arch})
          </p>
        </div>
        <span className={`badge ${isNative ? 'badge-ok' : 'badge-warn'}`}>
          <span
            className={`status-dot ${signalingOnline ? 'online' : isNative ? 'connecting' : ''}`}
          />
          {isNative ? (signalingOnline ? 'Ready & Online' : 'Native Ready') : 'Phase 1 Foundation'}
        </span>
      </header>

      {/* Hero "Your Address" Spotlight */}
      <section className="hero-address" aria-label="Your RemoteX address">
        <div>
          <p className="hero-eyebrow">Your Address</p>
          <div className="hero-id-row">
            <span className="hero-id-number" data-testid="home-device-id">
              {deviceIdentity?.formattedDeviceId ?? '--- --- ---'}
            </span>
            <button
              type="button"
              className="btn"
              onClick={handleCopyId}
              disabled={!deviceIdentity || deviceIdentity.formattedDeviceId.includes('-')}
              style={{ padding: '6px 12px', fontSize: 12 }}
            >
              {copied ? 'Copied!' : 'Copy ID'}
            </button>
          </div>
          <div className="hero-meta-row">
            <span className="badge">
              <svg
                width="11"
                height="11"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                aria-hidden="true"
              >
                <rect x="4" y="11" width="16" height="10" rx="2" />
                <path d="M8 11V7a4 4 0 0 1 8 0v4" />
              </svg>
              {deviceIdentity?.storageBackend ?? 'Ed25519 Identity'}
            </span>
            <span className={`badge ${signalingOnline ? 'badge-ok' : ''}`}>
              {signalingOnline
                ? 'Signaling Online'
                : isNative
                  ? 'Go Online in Dashboard'
                  : 'Preview Mode'}
            </span>
          </div>
        </div>

        <div className="row-actions" style={{ marginTop: 0 }}>
          <button type="button" className="btn btn-primary" onClick={() => onNavigate('dashboard')}>
            Open Dashboard
          </button>
          <button type="button" className="btn" onClick={() => onNavigate('connect')}>
            Remote Connect
          </button>
        </div>
      </section>

      {!isNative ? (
        <NoticeBanner tone="warn">
          <strong>Phase 1 Status:</strong> Remote screen viewing, remote input control, and WebRTC
          connections are <strong>not implemented yet</strong> in browser preview mode. Launch the
          native <code>RemoteX.app</code> build for live hardware capture and remote control.
        </NoticeBanner>
      ) : null}

      {/* Discovery Filter Tabs + Grid / List Switcher */}
      <div className="hub-toolbar">
        <div className="hub-tabs" role="tablist" aria-label="Device collections">
          {(
            [
              ['overview', 'Overview'],
              ['favorites', `Favorites (${favorites.size})`],
              ['recent', 'Recent Sessions'],
              ['registered', 'Registered'],
            ] as Array<[HubTab, string]>
          ).map(([tabId, label]) => (
            <button
              key={tabId}
              type="button"
              role="tab"
              aria-selected={hubTab === tabId}
              className={`hub-tab ${hubTab === tabId ? 'active' : ''}`}
              onClick={() => setHubTab(tabId)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="view-switcher" role="group" aria-label="Layout view switcher">
          <button
            type="button"
            className={`view-btn ${viewMode === 'grid' ? 'active' : ''}`}
            aria-label="Grid view"
            aria-pressed={viewMode === 'grid'}
            title="Grid view"
            onClick={() => setViewMode('grid')}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="3" y="3" width="8" height="8" rx="1.8" />
              <rect x="13" y="3" width="8" height="8" rx="1.8" />
              <rect x="3" y="13" width="8" height="8" rx="1.8" />
              <rect x="13" y="13" width="8" height="8" rx="1.8" />
            </svg>
          </button>
          <button
            type="button"
            className={`view-btn ${viewMode === 'list' ? 'active' : ''}`}
            aria-label="List view"
            aria-pressed={viewMode === 'list'}
            title="List view"
            onClick={() => setViewMode('list')}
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
              <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
          </button>
        </div>
      </div>

      {/* Overview Feature Cards (Original RemoteX — zero ads) */}
      {hubTab === 'overview' ? (
        <section style={{ marginBottom: 24 }}>
          <p className="section-label">Workspace Overview</p>
          <div className="spotlight-grid">
            <article className="spotlight-card spotlight-card-featured">
              <div>
                <div
                  style={{ fontSize: 11, opacity: 0.85, fontWeight: 600, letterSpacing: '0.06em' }}
                >
                  REMOTEX ENGINE
                </div>
                <h2 style={{ margin: '6px 0 4px', fontSize: 20, fontWeight: 800 }}>
                  v{systemInfo.appVersion} {isNative ? 'Native' : 'Preview'}
                </h2>
                <p style={{ margin: 0, fontSize: 12.5, opacity: 0.88 }}>
                  HW H.264 &bull; WebRTC P2P/TURN &bull; Drag, double-click, shortcuts &amp; file
                  transfer.
                </p>
              </div>
              <div>
                <button
                  type="button"
                  className="btn btn-white"
                  onClick={() => onNavigate('connect')}
                >
                  New Connection
                </button>
              </div>
            </article>

            <article className="spotlight-card">
              <div>
                <div className="card-title" style={{ marginBottom: 6 }}>
                  System &amp; Security
                </div>
                <dl style={{ margin: 0, display: 'grid', rowGap: 4, fontSize: 12.5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <dt className="muted">Execution</dt>
                    <dd style={{ margin: 0, fontWeight: 600 }}>{systemInfo.runtimeMode}</dd>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <dt className="muted">Platform</dt>
                    <dd style={{ margin: 0, fontWeight: 600 }}>
                      {systemInfo.os} ({systemInfo.arch})
                    </dd>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <dt className="muted">Display Server</dt>
                    <dd style={{ margin: 0, fontWeight: 600 }}>{systemInfo.displayServer}</dd>
                  </div>
                </dl>
              </div>
              <button type="button" className="btn" onClick={() => onNavigate('diagnostics')}>
                Health &amp; AI Check
              </button>
            </article>

            <article className="spotlight-card">
              <div>
                <div className="card-title" style={{ marginBottom: 6 }}>
                  Quick Actions
                </div>
                <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                  Manage saved devices, review session metadata, or configure LAN server settings.
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => onNavigate('address-book')}
                >
                  Address Book
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => onNavigate('settings')}
                >
                  Settings
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '6px 10px', fontSize: 12 }}
                  onClick={() => onNavigate('account')}
                >
                  {accessToken ? 'Account' : 'Sign In'}
                </button>
              </div>
            </article>
          </div>
        </section>
      ) : null}

      {/* Devices Section (Grid / List) */}
      <section>
        <p className="section-label">
          {hubTab === 'favorites'
            ? 'Favorite Devices'
            : hubTab === 'recent'
              ? 'Recent Sessions'
              : hubTab === 'registered'
                ? 'Account Devices'
                : 'Recent & Saved Devices'}
        </p>

        {visibleTiles.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '34px 20px' }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              {hubTab === 'favorites'
                ? 'No favorite devices pinned yet'
                : !accessToken
                  ? 'Sign in to sync your devices & history'
                  : 'No devices to display here yet'}
            </div>
            <p className="muted" style={{ margin: '0 auto 14px', maxWidth: 420, fontSize: 12.5 }}>
              {hubTab === 'favorites'
                ? 'Click the star icon on any saved or recent device tile to pin it for instant access.'
                : 'Use the Quick Remote Address bar at the top to connect to any 9-digit RemoteX ID.'}
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate(accessToken ? 'connect' : 'account')}
            >
              {accessToken ? 'Start New Session' : 'Sign In on Account'}
            </button>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="device-grid">
            {visibleTiles.map((tile) => {
              const starred = favorites.has(tile.id);
              const isSelf = tile.id === localDigits;
              return (
                <div
                  key={`${tile.source}-${tile.id}`}
                  className="device-tile"
                  role="button"
                  tabIndex={0}
                  onClick={() => !isSelf && connectTo(tile.id)}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !isSelf) {
                      e.preventDefault();
                      connectTo(tile.id);
                    }
                  }}
                >
                  <div className="device-tile-art" style={{ background: auroraForId(tile.id) }}>
                    <div className="device-tile-top">
                      <span
                        className={`status-dot ${tile.online ? 'online' : ''}`}
                        title={tile.online ? 'Online' : 'Offline'}
                      />
                      <button
                        type="button"
                        className={`star-btn ${starred ? 'starred' : ''}`}
                        aria-label={starred ? 'Remove from favorites' : 'Add to favorites'}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(tile.id);
                        }}
                      >
                        {starred ? '★' : '☆'}
                      </button>
                    </div>
                    <span className="device-tile-id">{tile.formattedId}</span>
                  </div>
                  <div className="device-tile-body">
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: 13,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {tile.label}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {tile.subtitle}
                      </div>
                    </div>
                    {isSelf ? (
                      <span className="badge badge-ok">You</span>
                    ) : (
                      <span
                        style={{
                          color: 'var(--accent)',
                          fontSize: 12,
                          fontWeight: 600,
                          flexShrink: 0,
                        }}
                      >
                        Connect
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="device-list">
            {visibleTiles.map((tile) => {
              const starred = favorites.has(tile.id);
              const isSelf = tile.id === localDigits;
              return (
                <div key={`${tile.source}-${tile.id}`} className="device-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <div
                      className="device-row-thumb"
                      style={{ background: auroraForId(tile.id) }}
                    />
                    <span className={`status-dot ${tile.online ? 'online' : ''}`} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600 }}>
                        {tile.label}{' '}
                        <code style={{ fontSize: 12, opacity: 0.85 }}>{tile.formattedId}</code>
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {tile.subtitle}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={starred ? 'Remove from favorites' : 'Add to favorites'}
                      style={{ color: starred ? '#facc15' : undefined }}
                      onClick={() => toggleFavorite(tile.id)}
                    >
                      {starred ? '★' : '☆'}
                    </button>
                    {isSelf ? (
                      <span className="badge badge-ok">This Device</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '6px 12px', fontSize: 12 }}
                        onClick={() => connectTo(tile.id)}
                      >
                        Connect
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
