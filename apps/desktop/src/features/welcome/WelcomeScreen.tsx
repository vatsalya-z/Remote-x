import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import {
  API_URL_UPDATED_EVENT,
  clearCustomApiUrlOverride,
  deriveWsSignalingUrl,
  discoverLiveServerEndpoint,
  fetchAddressBook,
  fetchSessionHistory,
  getApiBaseUrl,
  isCustomApiUrlOverride,
  setApiBaseUrl,
} from '../../services/controlPlaneApi';
import {
  extractErrorMessage,
  fetchHardwareProfile,
  registerAndConnectSignaling,
} from '../../services/tauriBridge';
import type {
  AddressBookEntryDto,
  AuthUserDto,
  DesktopRoute,
  HardwareProfileDto,
  PreviewDeviceIdentityDto,
  SessionHistoryItemDto,
  SessionRuntimeSnapshotDto,
  SystemInfoDto,
} from '../../types/desktop';

function formatNineDigit(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 9);
  const parts: string[] = [];
  if (digits.length > 0) parts.push(digits.slice(0, 3));
  if (digits.length > 3) parts.push(digits.slice(3, 6));
  if (digits.length > 6) parts.push(digits.slice(6, 9));
  return parts.join(' ');
}

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatDurationMinutes(durationMs: number | null | undefined): string {
  if (!durationMs || durationMs <= 0) return '1 min';
  const mins = Math.max(1, Math.round(durationMs / 60_000));
  return `${mins} min`;
}

function formatRelativeTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const timeStr = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return `Today, ${timeStr}`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return `Yesterday, ${timeStr}`;

  const datePart = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${datePart}, ${timeStr}`;
}

function OsIcon({ os }: { os: string }) {
  const lower = os.toLowerCase();
  if (lower.includes('win')) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="#2589F5" aria-hidden="true">
        <path d="M2.5 5.6L10.3 4.5V11.4H2.5V5.6ZM11.4 4.4L21.5 3V11.4H11.4V4.4ZM2.5 12.6H10.3V19.5L2.5 18.4V12.6ZM11.4 12.6H21.5V21L11.4 19.6V12.6Z" />
      </svg>
    );
  }
  if (lower.includes('mac') || lower.includes('darwin')) {
    return (
      <svg width="19" height="19" viewBox="0 0 24 24" fill="#64748B" aria-hidden="true">
        <path d="M16.36 12.7c.02 2.48 2.18 3.31 2.2 3.32-.02.06-.34 1.18-1.13 2.34-.68 1-1.39 2-2.5 2.02-1.09.02-1.44-.65-2.69-.65-1.25 0-1.64.63-2.67.67-1.07.04-1.89-1.07-2.58-2.06-1.41-2.03-2.48-5.73-1.04-8.23.72-1.24 2-2.03 3.39-2.05 1.05-.02 2.05.71 2.69.71.64 0 1.85-.88 3.12-.75.53.02 2.02.21 2.98 1.62-.08.05-1.78 1.04-1.77 3.06zM14.32 6.08c.57-.69.95-1.65.85-2.61-.82.03-1.82.55-2.41 1.24-.52.61-.98 1.59-.86 2.53.92.07 1.85-.47 2.42-1.16z" />
      </svg>
    );
  }
  if (lower.includes('linux') || lower.includes('ubuntu')) {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <ellipse cx="12" cy="14" rx="5.5" ry="6.5" fill="#1E293B" />
        <ellipse cx="12" cy="15.2" rx="3.4" ry="4.4" fill="#F8FAFC" />
        <circle cx="12" cy="7.5" r="3.8" fill="#1E293B" />
        <circle cx="10.7" cy="6.8" r="0.8" fill="#FFFFFF" />
        <circle cx="13.3" cy="6.8" r="0.8" fill="#FFFFFF" />
        <path d="M10.4 8.5L12 9.8L13.6 8.5H10.4Z" fill="#F59E0B" />
        <ellipse cx="9" cy="20.2" rx="2.3" ry="1.1" fill="#F59E0B" />
        <ellipse cx="15" cy="20.2" rx="2.3" ry="1.1" fill="#F59E0B" />
      </svg>
    );
  }
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#64748B"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
      <path d="M8.5 20h7M12 16.5V20" />
    </svg>
  );
}

type YdrTab = 'all' | 'mine' | 'favorites' | 'recent';
type YdrViewMode = 'grid' | 'list';

const FAVORITES_KEY = 'remotex.favorites';
const VIEW_MODE_KEY = 'remotex.hubViewMode';
const AURORA_CLASSES = ['rx-art-blue', 'rx-art-indigo', 'rx-art-emerald', 'rx-art-slate'] as const;

function auroraClassForId(raw: string): string {
  let sum = 0;
  for (let i = 0; i < raw.length; i += 1) {
    sum += raw.charCodeAt(i);
  }
  return AURORA_CLASSES[sum % AURORA_CLASSES.length] ?? 'rx-art-blue';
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

interface HomeDeviceRow {
  id: string;
  formattedId: string;
  name: string;
  os: string;
  online: boolean;
  isCurrent: boolean;
}

interface YdrDeviceTile {
  id: string;
  formattedId: string;
  name: string;
  osLabel: string;
  lastText: string;
  online: boolean;
  mine: boolean;
  recent: boolean;
  isCurrent: boolean;
  artClass: string;
}

export function WelcomeScreen({
  systemInfo,
  deviceIdentity,
  authUser = null,
  accessToken = null,
  snapshot = null,
  identityBusy = false,
  onNavigate,
  onConnectDevice,
  onReload,
  onRotateKey,
  onRevokeIdentity,
  onReprovisionIdentity,
}: {
  systemInfo: SystemInfoDto;
  deviceIdentity?: PreviewDeviceIdentityDto | null;
  authUser?: AuthUserDto | null;
  accessToken?: string | null;
  snapshot?: SessionRuntimeSnapshotDto | null;
  identityBusy?: boolean;
  onNavigate: (route: DesktopRoute) => void;
  onConnectDevice?: (deviceId: string) => void;
  onReload?: () => void;
  onRotateKey?: () => void;
  onRevokeIdentity?: () => void;
  onReprovisionIdentity?: () => void;
}) {
  const isNative = systemInfo.runtimeMode === 'tauri';
  const [remoteId, setRemoteId] = useState('');
  const [copied, setCopied] = useState(false);
  const [hw, setHw] = useState<HardwareProfileDto | null>(null);
  const [addressBook, setAddressBook] = useState<AddressBookEntryDto[]>([]);
  const [history, setHistory] = useState<SessionHistoryItemDto[]>([]);
  const [manageOpen, setManageOpen] = useState(false);
  const [apiUrl, setApiUrl] = useState(() => getApiBaseUrl());
  const [wsUrl, setWsUrl] = useState(() => deriveWsSignalingUrl(getApiBaseUrl()));
  const [deviceLabel, setDeviceLabel] = useState(() =>
    systemInfo.os === 'windows'
      ? 'Windows PC'
      : systemInfo.os === 'linux'
        ? 'Linux Device'
        : 'MacBook Air',
  );
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [ydrTab, setYdrTab] = useState<YdrTab>('all');
  const [viewMode, setViewMode] = useState<YdrViewMode>(() => {
    try {
      return window.localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });
  const [favorites, setFavorites] = useState<Set<string>>(() => loadFavorites());

  useEffect(() => {
    try {
      window.localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // Ignore storage errors.
    }
  }, [viewMode]);

  const toggleFavorite = (deviceId: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(deviceId)) {
        next.delete(deviceId);
      } else {
        next.add(deviceId);
      }
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  };

  useEffect(() => {
    const syncUrl = () => {
      const latest = getApiBaseUrl();
      setApiUrl(latest);
      setWsUrl(deriveWsSignalingUrl(latest));
    };
    window.addEventListener(API_URL_UPDATED_EVENT, syncUrl);
    return () => window.removeEventListener(API_URL_UPDATED_EVENT, syncUrl);
  }, []);

  useEffect(() => {
    if (!isNative) return;
    let cancelled = false;
    void fetchHardwareProfile()
      .then((profile) => {
        if (!cancelled && profile) {
          setHw(profile);
          setDeviceLabel(`${profile.chip} (${profile.model})`);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isNative]);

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

  const localDigits = deviceIdentity?.previewDeviceId.replace(/\s+/g, '') ?? '';
  const hasValidLocalId = Boolean(
    deviceIdentity?.formattedDeviceId && !deviceIdentity.formattedDeviceId.includes('-'),
  );
  const signalingOnline = snapshot?.signalingState === 'online';
  const isRevoked = deviceIdentity?.status === 'revoked';

  const friendlyName = hw
    ? hw.chip
    : systemInfo.os === 'windows'
      ? 'Windows PC'
      : systemInfo.os === 'linux'
        ? 'Linux Desktop'
        : 'MacBook Air';
  const osSummary = hw ? `${hw.chip} • ${hw.osVersion}` : `${systemInfo.os} • ${systemInfo.arch}`;

  const firstName =
    authUser?.displayName?.trim().split(/\s+/)[0] || authUser?.email?.split('@')[0] || '';
  const greetingHeading = firstName
    ? `${greetingForNow()}, ${firstName}`
    : `${greetingForNow()}, Welcome back`;

  const handleCopyId = () => {
    if (!hasValidLocalId || !deviceIdentity) return;
    void navigator.clipboard
      ?.writeText(deviceIdentity.formattedDeviceId.replace(/\s+/g, ''))
      .catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleConnectSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = remoteId.replace(/\D/g, '');
    if (cleaned.length !== 9) {
      if (remoteId.trim().length === 0) {
        onNavigate('connect');
        return;
      }
      setActionError('Please enter a valid 9-digit RemoteX ID.');
      return;
    }
    setActionError(null);
    if (onConnectDevice) {
      onConnectDevice(formatNineDigit(cleaned));
    } else {
      onNavigate('connect');
    }
  };

  const handleGoOnline = async () => {
    if (!isNative) {
      onNavigate('dashboard');
      return;
    }
    if (!accessToken) {
      onNavigate('account');
      return;
    }
    setBusyAction(true);
    setActionError(null);
    setActionMsg(null);
    try {
      let targetApi = apiUrl;
      let targetWs = wsUrl;
      if (!isCustomApiUrlOverride()) {
        const discovered = await discoverLiveServerEndpoint();
        if (discovered) {
          targetApi = discovered.apiBaseUrl;
          targetWs = discovered.wsUrl;
          setApiUrl(targetApi);
          setWsUrl(targetWs);
        }
      }
      const reg = await registerAndConnectSignaling({
        apiBaseUrl: targetApi,
        wsUrl: targetWs,
        accessToken,
        deviceName: deviceLabel,
      });
      setActionMsg(`Online as Device ID ${formatNineDigit(reg.publicDeviceId)}`);
      onReload?.();
      setManageOpen(false);
    } catch (err) {
      setActionError(extractErrorMessage(err, 'Unable to go online.'));
    } finally {
      setBusyAction(false);
    }
  };

  const deviceRows = useMemo<HomeDeviceRow[]>(() => {
    const map = new Map<string, HomeDeviceRow>();

    // Always list the current device first
    map.set(localDigits || 'self', {
      id: localDigits || 'self',
      formattedId: deviceIdentity?.formattedDeviceId ?? '--- --- ---',
      name: `${friendlyName} (This Device)`,
      os: systemInfo.os,
      online: signalingOnline,
      isCurrent: true,
    });

    for (const rd of snapshot?.registeredDevices ?? []) {
      const digits = rd.publicDeviceId.replace(/\s+/g, '');
      if (!digits || digits === localDigits || rd.isRevoked) continue;
      map.set(digits, {
        id: digits,
        formattedId: formatNineDigit(digits),
        name: rd.deviceName,
        os: 'desktop',
        online: false,
        isCurrent: false,
      });
    }

    for (const ab of addressBook) {
      const digits = ab.targetPublicDeviceId.replace(/\s+/g, '');
      if (!digits || digits === localDigits) continue;
      map.set(digits, {
        id: digits,
        formattedId: formatNineDigit(digits),
        name: ab.alias,
        os: ab.alias.toLowerCase().includes('mac')
          ? 'macos'
          : ab.alias.toLowerCase().includes('ubuntu') || ab.alias.toLowerCase().includes('linux')
            ? 'linux'
            : 'windows',
        online: ab.presenceState === 'online',
        isCurrent: false,
      });
    }

    return Array.from(map.values()).slice(0, 4);
  }, [
    addressBook,
    deviceIdentity?.formattedDeviceId,
    friendlyName,
    localDigits,
    signalingOnline,
    snapshot?.registeredDevices,
    systemInfo.os,
  ]);

  const recentRows = useMemo(() => history.slice(0, 3), [history]);

  const ydrTiles = useMemo<YdrDeviceTile[]>(() => {
    const map = new Map<string, YdrDeviceTile>();
    const selfId = localDigits || 'self';
    const currentOsLabel =
      systemInfo.os === 'windows'
        ? 'Windows'
        : systemInfo.os === 'macos'
          ? 'macOS'
          : systemInfo.os === 'linux'
            ? 'Linux'
            : 'Desktop';

    map.set(selfId, {
      id: selfId,
      formattedId: deviceIdentity?.formattedDeviceId ?? '--- --- ---',
      name: `${friendlyName} (This Device)`,
      osLabel: hw ? `${hw.osVersion}` : currentOsLabel,
      lastText: signalingOnline ? 'Active now' : 'This device',
      online: signalingOnline,
      mine: true,
      recent: false,
      isCurrent: true,
      artClass: auroraClassForId(selfId),
    });

    for (const rd of snapshot?.registeredDevices ?? []) {
      const digits = rd.publicDeviceId.replace(/\s+/g, '');
      if (!digits || digits === localDigits || rd.isRevoked) continue;
      map.set(digits, {
        id: digits,
        formattedId: formatNineDigit(digits),
        name: rd.deviceName,
        osLabel: rd.deviceName.toLowerCase().includes('mac')
          ? 'macOS'
          : rd.deviceName.toLowerCase().includes('ubuntu') ||
              rd.deviceName.toLowerCase().includes('linux')
            ? 'Linux'
            : 'Desktop',
        lastText: 'My device',
        online: false,
        mine: true,
        recent: false,
        isCurrent: false,
        artClass: auroraClassForId(digits),
      });
    }

    for (const ab of addressBook) {
      const digits = ab.targetPublicDeviceId.replace(/\s+/g, '');
      if (!digits || digits === localDigits) continue;
      const existing = map.get(digits);
      map.set(digits, {
        id: digits,
        formattedId: formatNineDigit(digits),
        name: ab.alias,
        osLabel: ab.alias.toLowerCase().includes('mac')
          ? 'macOS'
          : ab.alias.toLowerCase().includes('ubuntu') || ab.alias.toLowerCase().includes('linux')
            ? 'Linux'
            : 'Windows',
        lastText:
          ab.presenceState === 'online'
            ? 'Active now'
            : ab.lastConnectedAt
              ? formatRelativeTimestamp(ab.lastConnectedAt)
              : 'Saved device',
        online: ab.presenceState === 'online',
        mine: existing?.mine ?? false,
        recent: Boolean(ab.lastConnectedAt) || Boolean(existing?.recent),
        isCurrent: false,
        artClass: auroraClassForId(digits),
      });
    }

    for (const s of history) {
      const hostD = s.hostPublicDeviceId.replace(/\s+/g, '');
      const viewerD = s.viewerPublicDeviceId.replace(/\s+/g, '');
      const peerDigits = localDigits && hostD === localDigits ? viewerD : hostD;
      if (!peerDigits || peerDigits === localDigits) continue;
      const existing = map.get(peerDigits);
      if (existing) {
        existing.recent = true;
        if (!existing.online && s.startedAt) {
          existing.lastText = formatRelativeTimestamp(s.startedAt);
        }
      } else {
        map.set(peerDigits, {
          id: peerDigits,
          formattedId: formatNineDigit(peerDigits),
          name: `Device ${formatNineDigit(peerDigits)}`,
          osLabel: 'Remote Peer',
          lastText: formatRelativeTimestamp(s.startedAt),
          online: false,
          mine: false,
          recent: true,
          isCurrent: false,
          artClass: auroraClassForId(peerDigits),
        });
      }
    }

    return Array.from(map.values());
  }, [
    addressBook,
    deviceIdentity?.formattedDeviceId,
    friendlyName,
    history,
    hw,
    localDigits,
    signalingOnline,
    snapshot?.registeredDevices,
    systemInfo.os,
  ]);

  const visibleYdrTiles = useMemo(() => {
    if (ydrTab === 'mine') return ydrTiles.filter((t) => t.mine);
    if (ydrTab === 'favorites') return ydrTiles.filter((t) => favorites.has(t.id));
    if (ydrTab === 'recent') return ydrTiles.filter((t) => t.recent);
    return ydrTiles;
  }, [favorites, ydrTab, ydrTiles]);

  const connectTarget = (id: string) => {
    if (onConnectDevice) {
      onConnectDevice(id);
    } else {
      onNavigate('connect');
    }
  };

  return (
    <div className="rx-home">
      {/* Greeting Header */}
      <header className="rx-home-greeting">
        <h1>
          {greetingHeading} <span aria-hidden="true">👋</span>
        </h1>
        <p>Your secure remote workspace, anywhere in the world.</p>
      </header>

      {!isNative ? (
        <NoticeBanner tone="warn">
          <strong>Preview Mode:</strong> Live capture, input control, and WebRTC connections are{' '}
          <strong>not implemented yet</strong> in browser preview. Launch the native{' '}
          <code>RemoteX.app</code> build for real sessions.
        </NoticeBanner>
      ) : null}

      {actionError ? <NoticeBanner tone="err">{actionError}</NoticeBanner> : null}
      {actionMsg ? <NoticeBanner tone="ok">{actionMsg}</NoticeBanner> : null}

      {/* Row 1: Two Hero Frosted Glass Cards */}
      <section className="rx-hero-grid" aria-label="Device identity and remote connect">
        {/* Left: This Device Card */}
        <article className="rx-glass-card rx-this-device">
          <div className="rx-card-eyebrow">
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
              <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
              <path d="M8.5 20h7M12 16.5V20" />
            </svg>
            <span>This Device</span>
          </div>

          <div className="rx-this-id-row">
            <span
              className="rx-this-id"
              data-testid="home-device-id"
              style={isRevoked ? { opacity: 0.45, textDecoration: 'line-through' } : undefined}
            >
              {deviceIdentity?.formattedDeviceId ?? '--- --- ---'}
            </span>
            <button
              type="button"
              className="rx-copy-icon-btn"
              onClick={handleCopyId}
              disabled={!hasValidLocalId || isRevoked}
              aria-label={copied ? 'Copied' : 'Copy ID'}
              title={copied ? 'Copied!' : 'Copy Device ID'}
            >
              {copied ? (
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#16a34a"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 6L9 17l-5-5" />
                </svg>
              ) : (
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="9" y="9" width="12" height="12" rx="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              )}
            </button>
          </div>

          <div className="rx-status-line">
            {isRevoked ? (
              <>
                <span className="status-dot revoked" />
                <span style={{ color: 'var(--status-err-text)' }}>Device identity revoked</span>
                {onReprovisionIdentity ? (
                  <button
                    type="button"
                    className="rx-status-link"
                    onClick={onReprovisionIdentity}
                    disabled={identityBusy}
                  >
                    Re-provision New ID
                  </button>
                ) : null}
              </>
            ) : signalingOnline ? (
              <>
                <span className="status-dot online" />
                <span>Ready to connect</span>
              </>
            ) : (
              <>
                <span className="status-dot connecting" />
                <span>{isNative ? 'Offline' : 'Preview mode'}</span>
                {isNative ? (
                  <button
                    type="button"
                    className="rx-status-link"
                    onClick={() => void handleGoOnline()}
                    disabled={busyAction}
                  >
                    {busyAction ? 'Connecting…' : 'Go Online'}
                  </button>
                ) : null}
              </>
            )}
          </div>

          <div className="rx-this-footer">
            <span className="rx-this-os" title={osSummary}>
              <OsIcon os={systemInfo.os} />
              <span>{osSummary}</span>
            </span>
            <button
              type="button"
              className="rx-more-btn"
              aria-label="Device options"
              title="Manage device & server settings"
              onClick={() => setManageOpen(true)}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <circle cx="5" cy="12" r="1.8" />
                <circle cx="12" cy="12" r="1.8" />
                <circle cx="19" cy="12" r="1.8" />
              </svg>
            </button>
          </div>
        </article>

        {/* Right: Connect to a Remote Device Card */}
        <article className="rx-glass-card rx-connect-card">
          <h2 className="rx-connect-title">
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" />
            </svg>
            <span>Connect to a Remote Device</span>
          </h2>

          <form className="rx-connect-form" onSubmit={handleConnectSubmit}>
            <input
              id="home-remote-id"
              name="remoteId"
              type="text"
              inputMode="numeric"
              className="rx-connect-input"
              aria-label="Enter Remote ID"
              placeholder="Enter Remote ID"
              value={remoteId}
              onChange={(e) => setRemoteId(formatNineDigit(e.target.value))}
            />
            <button type="submit" className="rx-connect-btn">
              <span>Connect</span>
              <span aria-hidden="true">&rarr;</span>
            </button>
          </form>
        </article>
      </section>

      {/* Row 2: 4 Feature Quick Cards */}
      <section className="rx-feature-row" aria-label="Workspace features">
        <button
          type="button"
          className="rx-feature-card featured"
          onClick={() => onNavigate('connect')}
        >
          <span className="rx-feature-icon" aria-hidden="true">
            <svg
              width="26"
              height="26"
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
          </span>
          <span className="rx-feature-body">
            <span className="rx-feature-title-row">
              <span className="rx-feature-title">Remote Control</span>
            </span>
            <span className="rx-feature-desc">Access and control devices</span>
          </span>
          <span className="rx-chevron" aria-hidden="true">
            &rsaquo;
          </span>
        </button>

        <button type="button" className="rx-feature-card" onClick={() => onNavigate('connect')}>
          <span className="rx-feature-icon" aria-hidden="true" style={{ color: '#475569' }}>
            <svg
              width="25"
              height="25"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z" />
            </svg>
          </span>
          <span className="rx-feature-body">
            <span className="rx-feature-title-row">
              <span className="rx-feature-title">File Transfer</span>
              <span className="rx-pill-soon">Coming Soon</span>
            </span>
            <span className="rx-feature-desc">Send and receive files</span>
          </span>
          <span className="rx-chevron" aria-hidden="true">
            &rsaquo;
          </span>
        </button>

        <button type="button" className="rx-feature-card" onClick={() => onNavigate('connect')}>
          <span className="rx-feature-icon" aria-hidden="true">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="8.5" y="3" width="7" height="4" rx="1" />
              <path d="M15.5 5H18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2.5" />
            </svg>
          </span>
          <span className="rx-feature-body">
            <span className="rx-feature-title-row">
              <span className="rx-feature-title">Clipboard Sync</span>
              <span className="rx-pill-soon">Coming Soon</span>
            </span>
            <span className="rx-feature-desc">Sync text and content</span>
          </span>
          <span className="rx-chevron" aria-hidden="true">
            &rsaquo;
          </span>
        </button>

        <button type="button" className="rx-feature-card" onClick={() => onNavigate('dashboard')}>
          <span className="rx-feature-icon" aria-hidden="true">
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="2.5" y="5" width="12.5" height="9.5" rx="1.8" />
              <path d="M6.5 18h5M9 14.5V18" />
              <rect x="16.5" y="9" width="5" height="9" rx="1.2" />
            </svg>
          </span>
          <span className="rx-feature-body">
            <span className="rx-feature-title-row">
              <span className="rx-feature-title">Multi-Monitor</span>
            </span>
            <span className="rx-feature-desc">Work with multiple displays</span>
          </span>
          <span className="rx-chevron" aria-hidden="true">
            &rsaquo;
          </span>
        </button>
      </section>

      {/* Row 2.5: Your Devices & Recent (Aurora Visual Cards) */}
      <section className="rx-ydr-section" aria-labelledby="ydr-heading">
        <div className="rx-ydr-header">
          <h2 id="ydr-heading" className="rx-ydr-title">
            Your Devices &amp; Recent
          </h2>
          <div className="rx-ydr-toolbar">
            <div className="rx-ydr-tabs" role="tablist" aria-label="Device filters">
              {(
                [
                  ['all', 'All'],
                  ['mine', 'My Devices'],
                  ['favorites', 'Favorites'],
                  ['recent', 'Recent'],
                ] as Array<[YdrTab, string]>
              ).map(([tabId, label]) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={ydrTab === tabId}
                  className={`rx-ydr-tab ${ydrTab === tabId ? 'active' : ''}`}
                  onClick={() => setYdrTab(tabId)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="rx-ydr-view-switch" role="group" aria-label="Device view mode">
              <button
                type="button"
                className={`rx-ydr-view-btn ${viewMode === 'grid' ? 'active' : ''}`}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                title="Grid view"
                onClick={() => setViewMode('grid')}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
              </button>
              <button
                type="button"
                className={`rx-ydr-view-btn ${viewMode === 'list' ? 'active' : ''}`}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                title="List view"
                onClick={() => setViewMode('list')}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {visibleYdrTiles.length === 0 ? (
          <div className="rx-ydr-empty">
            {ydrTab === 'favorites'
              ? 'No favorite devices yet. Click the star icon on any device card to pin it here.'
              : ydrTab === 'recent'
                ? 'No recent connections yet. Connect to a device above to see it here.'
                : 'No devices found in this filter.'}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="rx-ydr-grid">
            {visibleYdrTiles.map((tile) => {
              const isFav = favorites.has(tile.id);
              return (
                <article key={tile.id} className="rx-ydr-card">
                  <div className={`rx-ydr-art ${tile.artClass}`}>
                    <span className="rx-ydr-status-pill">
                      <span className={`rx-ydr-status-dot ${tile.online ? 'online' : ''}`} />
                      {tile.online ? 'Online' : 'Offline'}
                    </span>
                    <button
                      type="button"
                      className="rx-ydr-star-btn"
                      aria-label={
                        isFav
                          ? `Remove ${tile.name} from favorites`
                          : `Add ${tile.name} to favorites`
                      }
                      aria-pressed={isFav}
                      onClick={() => toggleFavorite(tile.id)}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill={isFav ? '#fbbf24' : 'none'}
                        stroke={isFav ? '#fbbf24' : 'currentColor'}
                        strokeWidth="2"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                      </svg>
                    </button>
                  </div>
                  <div className="rx-ydr-body">
                    <div className="rx-ydr-name">{tile.name}</div>
                    <div className="rx-ydr-id">{tile.formattedId}</div>
                    <div className="rx-ydr-meta">
                      {tile.osLabel} &bull; {tile.lastText}
                    </div>
                    {tile.isCurrent ? (
                      <button
                        type="button"
                        className={`rx-ydr-cta ${tile.online ? 'online' : 'offline'}`}
                        disabled={!hasValidLocalId || isRevoked}
                        onClick={handleCopyId}
                      >
                        {copied ? 'Copied!' : 'Copy ID'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={`rx-ydr-cta ${tile.online ? 'online' : 'offline'}`}
                        onClick={() => connectTarget(tile.id)}
                      >
                        {tile.online ? 'Connect' : 'Connect when online'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rx-ydr-list">
            {visibleYdrTiles.map((tile) => {
              const isFav = favorites.has(tile.id);
              return (
                <div key={tile.id} className="rx-ydr-list-row">
                  <div className={`rx-ydr-swatch ${tile.artClass}`}>
                    <span className={`rx-ydr-status-dot ${tile.online ? 'online' : ''}`} />
                  </div>
                  <div className="rx-panel-row-main">
                    <div className="rx-panel-row-title">{tile.name}</div>
                    <div className="rx-panel-row-sub">
                      <span className="rx-ydr-id" style={{ fontSize: 12 }}>
                        {tile.formattedId}
                      </span>
                      <span>&bull;</span>
                      <span>{tile.osLabel}</span>
                      <span>&bull;</span>
                      <span>{tile.online ? 'Online' : tile.lastText}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rx-ydr-star-btn list"
                    aria-label={
                      isFav ? `Remove ${tile.name} from favorites` : `Add ${tile.name} to favorites`
                    }
                    aria-pressed={isFav}
                    onClick={() => toggleFavorite(tile.id)}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill={isFav ? '#f59e0b' : 'none'}
                      stroke={isFav ? '#f59e0b' : 'currentColor'}
                      strokeWidth="2"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
                    </svg>
                  </button>
                  {tile.isCurrent ? (
                    <button
                      type="button"
                      className="rx-add-device-btn"
                      disabled={!hasValidLocalId || isRevoked}
                      onClick={handleCopyId}
                    >
                      {copied ? 'Copied!' : 'Copy ID'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={tile.online ? 'btn btn-primary' : 'rx-add-device-btn'}
                      onClick={() => connectTarget(tile.id)}
                    >
                      Connect
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Row 3: Two Equal Bottom Panels (My Devices & Recent Sessions) */}
      <section className="rx-bottom-grid" aria-label="Devices and recent sessions">
        {/* Left: My Devices */}
        <article className="rx-list-panel">
          <div className="rx-list-header">
            <h2 className="rx-list-title">
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="2.5" y="4" width="19" height="12.5" rx="2" />
                <path d="M8.5 20h7M12 16.5V20" />
              </svg>
              <span>My Devices ({deviceRows.length})</span>
            </h2>
            <button
              type="button"
              className="rx-add-device-btn"
              onClick={() => onNavigate('address-book')}
            >
              <span aria-hidden="true">+</span>
              <span>Add Device</span>
            </button>
          </div>

          <div className="rx-list-rows">
            {deviceRows.map((d) => (
              <div key={d.id} className="rx-panel-row">
                <span className="rx-os-icon-box">
                  <OsIcon os={d.os} />
                </span>
                <div className="rx-panel-row-main">
                  <div className="rx-panel-row-title">{d.name}</div>
                  <div className="rx-panel-row-sub">
                    <span className={`status-dot ${d.online ? 'online' : ''}`} />
                    <span>{d.online ? 'Online' : 'Offline'}</span>
                  </div>
                </div>
                {d.isCurrent ? <span className="rx-badge-current">Current</span> : null}
                <button
                  type="button"
                  className="rx-more-btn"
                  aria-label={d.isCurrent ? 'Open device settings' : `Connect to ${d.name}`}
                  onClick={() => (d.isCurrent ? setManageOpen(true) : connectTarget(d.id))}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <circle cx="5" cy="12" r="1.8" />
                    <circle cx="12" cy="12" r="1.8" />
                    <circle cx="19" cy="12" r="1.8" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        </article>

        {/* Right: Recent Sessions */}
        <article className="rx-list-panel">
          <div className="rx-list-header">
            <h2 className="rx-list-title">
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7.5V12l3.2 2" />
              </svg>
              <span>Recent Sessions</span>
            </h2>
            <button
              type="button"
              className="rx-view-all-link"
              onClick={() => onNavigate('history')}
            >
              <span>View All</span>
              <span aria-hidden="true">&rarr;</span>
            </button>
          </div>

          <div className="rx-list-rows">
            {recentRows.length === 0 ? (
              <div className="rx-empty-row">
                {accessToken
                  ? 'No recent sessions yet. Connect to a device above to get started.'
                  : 'Sign in from the Account menu to sync your session history.'}
              </div>
            ) : (
              recentRows.map((s) => {
                const hostD = s.hostPublicDeviceId.replace(/\s+/g, '');
                const viewerD = s.viewerPublicDeviceId.replace(/\s+/g, '');
                const peerDigits = localDigits && hostD === localDigits ? viewerD : hostD;
                const peerFormatted = formatNineDigit(peerDigits);
                return (
                  <div key={s.sessionId} className="rx-panel-row">
                    <span className="rx-os-icon-box">
                      <OsIcon os={peerDigits === hostD ? 'windows' : 'macos'} />
                    </span>
                    <div className="rx-panel-row-main">
                      <div className="rx-panel-row-title">{peerFormatted}</div>
                      <div className="rx-panel-row-sub">
                        <span>Remote Control &bull; {formatDurationMinutes(s.durationMs)}</span>
                      </div>
                    </div>
                    <span className="rx-panel-row-meta">
                      {formatRelativeTimestamp(s.startedAt)}
                    </span>
                    <button
                      type="button"
                      className="rx-more-btn"
                      aria-label={`Reconnect to ${peerFormatted}`}
                      onClick={() => connectTarget(peerDigits)}
                    >
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        <circle cx="5" cy="12" r="1.8" />
                        <circle cx="12" cy="12" r="1.8" />
                        <circle cx="19" cy="12" r="1.8" />
                      </svg>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </article>
      </section>

      {/* Clean Modal for Device & Server Options (keeps Home ultra-clean) */}
      {manageOpen ? (
        <div
          className="rx-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="manage-device-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setManageOpen(false);
          }}
        >
          <div className="rx-modal-panel">
            <div className="rx-modal-header">
              <h2 id="manage-device-title" className="rx-modal-title">
                Device &amp; Server Settings
              </h2>
              <button
                type="button"
                className="rx-more-btn"
                aria-label="Close"
                onClick={() => setManageOpen(false)}
              >
                &#10005;
              </button>
            </div>

            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              Device Label
              <input
                className="input-text"
                style={{ marginTop: 4, fontFamily: 'var(--font-sans)' }}
                value={deviceLabel}
                onChange={(e) => setDeviceLabel(e.target.value)}
              />
            </label>

            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              API Base URL
              <input
                className="input-text"
                style={{ marginTop: 4, fontSize: 12.5 }}
                value={apiUrl}
                onChange={(e) => {
                  const next = e.target.value;
                  setApiUrl(next);
                  setApiBaseUrl(next, { manual: true });
                  setWsUrl(deriveWsSignalingUrl(next));
                }}
              />
            </label>

            <label style={{ fontSize: 12.5, fontWeight: 600 }}>
              WebSocket Signaling URL
              <input
                className="input-text"
                style={{ marginTop: 4, fontSize: 12.5 }}
                value={wsUrl}
                onChange={(e) => setWsUrl(e.target.value)}
              />
            </label>

            <div className="row-actions" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busyAction}
                onClick={() => void handleGoOnline()}
              >
                {busyAction ? 'Connecting…' : 'Register & Go Online'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busyAction}
                onClick={() => {
                  clearCustomApiUrlOverride();
                  setBusyAction(true);
                  setActionError(null);
                  void discoverLiveServerEndpoint({ force: true })
                    .then((found) => {
                      if (!found) {
                        setActionError('Could not reach auto-discovery endpoint.');
                        return;
                      }
                      setApiUrl(found.apiBaseUrl);
                      setWsUrl(found.wsUrl);
                      setActionMsg(`Synced to latest server: ${found.apiBaseUrl}`);
                    })
                    .finally(() => setBusyAction(false));
                }}
              >
                Auto-Detect Server
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setManageOpen(false);
                  onNavigate('dashboard');
                }}
              >
                Open Devices
              </button>
            </div>

            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 12,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
              }}
            >
              {isRevoked && onReprovisionIdentity ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={identityBusy}
                  onClick={() => {
                    onReprovisionIdentity();
                    setManageOpen(false);
                  }}
                >
                  Re-provision New Identity
                </button>
              ) : (
                <>
                  {onRotateKey ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={identityBusy}
                      onClick={onRotateKey}
                    >
                      Rotate Key
                    </button>
                  ) : null}
                  {onRevokeIdentity ? (
                    <button
                      type="button"
                      className="btn"
                      disabled={identityBusy}
                      onClick={onRevokeIdentity}
                    >
                      Revoke Device
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
