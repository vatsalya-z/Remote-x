import { useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { HostApprovalModal } from '../components/HostApprovalModal';
import { NoticeBanner } from '../components/NoticeBanner';
import { PermissionOnboardingModal } from '../components/PermissionOnboardingModal';
import { Sidebar } from '../components/Sidebar';
import { TopCommandBar } from '../components/TopCommandBar';
import { AboutScreen } from '../features/about/AboutScreen';
import { AccountScreen } from '../features/account/AccountScreen';
import { AddressBookScreen } from '../features/address-book/AddressBookScreen';
import { ConnectScreen } from '../features/connect/ConnectScreen';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';
import { DiagnosticsScreen } from '../features/diagnostics/DiagnosticsScreen';
import { HistoryScreen } from '../features/history/HistoryScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { WelcomeScreen } from '../features/welcome/WelcomeScreen';
import { useTheme } from '../hooks/useTheme';
import { discoverLiveServerEndpoint, refreshAuthSession } from '../services/controlPlaneApi';
import {
  clearAuthRefreshToken,
  disconnectActiveSession,
  extractErrorMessage,
  fetchLiveSessionTelemetry,
  isTauriRuntime,
  loadAuthRefreshToken,
  openPermissionSettings,
  relaunchDesktopApp,
  requestAccessibilityPermission,
  requestScreenRecordingPermission,
  respondConnectionRequestNative,
  storeAuthRefreshToken,
  updateRuntimeAccessToken,
} from '../services/tauriBridge';
import { AppProvider, useAppState } from '../stores/appStore';
import type { AuthUserDto, SessionRuntimeSnapshotDto } from '../types/desktop';

function DesktopShell() {
  const { theme, setTheme, toggleTheme } = useTheme();
  const [authUser, setAuthUser] = useState<AuthUserDto | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [globalSnapshot, setGlobalSnapshot] = useState<SessionRuntimeSnapshotDto | null>(null);
  const [globalBusy, setGlobalBusy] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [permBannerDismissed, setPermBannerDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('remotex.permissions.bannerDismissed') === '1';
    } catch {
      return false;
    }
  });
  const [permModalOpen, setPermModalOpen] = useState(false);
  const {
    route,
    setRoute,
    connectTargetId,
    setConnectTargetId,
    openConnectWithId,
    loading,
    identityBusy,
    error,
    systemInfo,
    deviceIdentity,
    connectionStatus,
    reload,
    refreshSystemInfoSilently,
    rotateIdentityKey,
    revokeIdentity,
    reprovisionIdentity,
  } = useAppState();

  const nativeActive = isTauriRuntime();

  const applySessionTokens = useCallback(
    (
      user: AuthUserDto,
      nextAccess: string,
      nextRefresh?: string | null,
      nextExpiresAt?: number | null,
    ) => {
      setAuthUser(user);
      setAccessToken(nextAccess);
      setExpiresAt(nextExpiresAt ?? null);
      if (nextRefresh) {
        setRefreshToken(nextRefresh);
        void storeAuthRefreshToken(nextRefresh).catch(() => {});
      }
      void updateRuntimeAccessToken(nextAccess).catch(() => {});
    },
    [],
  );

  // Auto-discover the latest live server URL, then restore Supabase session from OS Keychain.
  useEffect(() => {
    if (!nativeActive) return;
    let cancelled = false;
    void (async () => {
      await discoverLiveServerEndpoint().catch(() => null);
      if (cancelled) return;
      const saved = await loadAuthRefreshToken().catch(() => null);
      if (!saved || cancelled) return;
      const res = await refreshAuthSession(saved);
      if (cancelled || !res.session) return;
      applySessionTokens(
        res.user,
        res.session.accessToken,
        res.session.refreshToken,
        res.session.expiresAt,
      );
    })().catch(() => {
      // Stale or offline server; user can sign in manually on Account screen.
    });
    return () => {
      cancelled = true;
    };
  }, [nativeActive, applySessionTokens]);

  // Auto-refresh JWT 5 minutes before expiry (prevents HTTP 401 after 1 hour).
  useEffect(() => {
    if (!refreshToken) return;
    const nowSec = Math.floor(Date.now() / 1000);
    const delayMs =
      expiresAt && expiresAt > nowSec
        ? Math.max(30_000, (expiresAt - nowSec - 300) * 1000)
        : 45 * 60 * 1000;
    const timer = window.setTimeout(() => {
      void refreshAuthSession(refreshToken)
        .then((res) => {
          if (res.session) {
            applySessionTokens(
              res.user,
              res.session.accessToken,
              res.session.refreshToken,
              res.session.expiresAt,
            );
          }
        })
        .catch(() => {});
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [refreshToken, expiresAt, applySessionTokens]);

  // Global telemetry poll so incoming requests and active sessions stay visible on ALL tabs.
  useEffect(() => {
    if (!nativeActive) return;
    const timer = window.setInterval(() => {
      void fetchLiveSessionTelemetry()
        .then((snap) => {
          if (snap) setGlobalSnapshot(snap);
        })
        .catch(() => {});
    }, 1000);
    return () => window.clearInterval(timer);
  }, [nativeActive]);

  const handleGlobalRespond = async (
    requestId: string,
    approve: boolean,
    allowView: boolean,
    allowControl: boolean,
    allowClipboard: boolean,
    allowFileTransfer: boolean,
    allowMultiMonitor: boolean,
  ) => {
    setGlobalBusy(true);
    setGlobalError(null);
    try {
      const next = await respondConnectionRequestNative({
        requestId,
        approve,
        allowView,
        allowControl,
        allowClipboard,
        allowFileTransfer,
        allowMultiMonitor,
        displayId: 0,
        icePolicy: 'all',
      });
      setGlobalSnapshot(next);
      if (approve) setRoute('dashboard');
    } catch (err) {
      setGlobalError(extractErrorMessage(err, 'Failed to respond to incoming request.'));
    } finally {
      setGlobalBusy(false);
    }
  };

  const requiredPermissions = systemInfo?.platformCapabilities.permissionsRequired ?? [];
  const pendingPermissions = requiredPermissions.filter((p) => p.granted === false);
  const grantedPermCount = requiredPermissions.filter((p) => p.granted === true).length;
  const showPermBanner =
    nativeActive &&
    !loading &&
    systemInfo?.runtimeMode === 'tauri' &&
    pendingPermissions.length > 0 &&
    !permBannerDismissed &&
    !permModalOpen;
  const showPermModal = permModalOpen && requiredPermissions.length > 0;

  const handleDismissPermModal = useCallback(() => {
    setPermModalOpen(false);
  }, []);

  const handleDismissPermBanner = useCallback(() => {
    setPermBannerDismissed(true);
    try {
      sessionStorage.setItem('remotex.permissions.bannerDismissed', '1');
    } catch {
      // Ignore sessionStorage restrictions.
    }
  }, []);

  const handleAllowPermission = useCallback(
    async (permissionId: string) => {
      if (permissionId === 'macos_screen_recording') {
        const granted = await requestScreenRecordingPermission();
        if (granted !== true) {
          await openPermissionSettings('macos_screen_recording');
        }
      } else if (permissionId === 'macos_accessibility') {
        const granted = await requestAccessibilityPermission();
        if (granted !== true) {
          await openPermissionSettings('macos_accessibility');
        }
      }
      await refreshSystemInfoSilently();
    },
    [refreshSystemInfoSilently],
  );

  const liveIncomingRequests = (globalSnapshot?.incomingRequests ?? []).filter((r) => {
    const exp = Date.parse(r.expiresAt);
    return !Number.isFinite(exp) || exp > Date.now();
  });
  const globalPendingRequest = route !== 'dashboard' ? (liveIncomingRequests[0] ?? null) : null;
  const showGlobalSessionBar =
    globalSnapshot !== null &&
    globalSnapshot.sessionState === 'active' &&
    route !== 'dashboard' &&
    route !== 'connect';

  return (
    <div className="app-frame">
      <Sidebar
        activeRoute={route}
        onNavigate={setRoute}
        appVersion={systemInfo?.appVersion ?? '0.1.0'}
        runtimeMode={systemInfo?.runtimeMode ?? 'browser_preview'}
      />

      <div className="app-main-shell">
        <div className="rx-bg-waves" aria-hidden="true">
          <svg viewBox="0 0 1200 360" preserveAspectRatio="none">
            <defs>
              <linearGradient id="rxWaveA" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#93c5fd" stopOpacity="0.06" />
                <stop offset="55%" stopColor="#60a5fa" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#bfdbfe" stopOpacity="0.08" />
              </linearGradient>
              <linearGradient id="rxWaveB" x1="15%" y1="0%" x2="100%" y2="85%">
                <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.04" />
                <stop offset="52%" stopColor="#3b82f6" stopOpacity="0.16" />
                <stop offset="100%" stopColor="#93c5fd" stopOpacity="0.05" />
              </linearGradient>
            </defs>
            <path
              d="M260,360 C420,170 590,30 850,40 C1020,46 1120,10 1200,0 L1200,360 Z"
              fill="url(#rxWaveA)"
            />
            <path
              d="M120,250 C340,120 560,210 820,105 C980,40 1110,95 1200,55 L1200,360 L120,360 Z"
              fill="url(#rxWaveB)"
            />
          </svg>
        </div>

        <TopCommandBar
          onNavigate={setRoute}
          theme={theme}
          onToggleTheme={toggleTheme}
          snapshot={globalSnapshot}
          identity={deviceIdentity}
          signedInLabel={authUser?.displayName || authUser?.email?.split('@')[0] || null}
          signedInEmail={authUser?.email || null}
          isNative={nativeActive}
          pendingRequestCount={liveIncomingRequests.length}
        />

        <main className="main-area">
          {globalError ? <NoticeBanner tone="err">{globalError}</NoticeBanner> : null}

          {showPermBanner ? (
            <div className="rx-perm-strip" role="status">
              <div className="rx-perm-strip-copy">
                <strong>
                  Allow incoming access on this Mac ({grantedPermCount}/
                  {requiredPermissions.length} ready)
                </strong>
                <span>You can already connect out to other devices right now.</span>
              </div>
              <div className="rx-perm-strip-actions">
                <button
                  type="button"
                  className="btn btn-primary rx-perm-strip-cta"
                  onClick={() => setPermModalOpen(true)}
                >
                  Enable Access
                </button>
                <button
                  type="button"
                  className="rx-perm-strip-dismiss"
                  aria-label="Dismiss permission banner"
                  onClick={handleDismissPermBanner}
                >
                  &times;
                </button>
              </div>
            </div>
          ) : null}

          {showGlobalSessionBar && globalSnapshot ? (
            <NoticeBanner tone="ok">
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span>
                  <strong>Active {globalSnapshot.role} Session</strong> &bull; SAS:{' '}
                  <code>{globalSnapshot.visualSas ?? 'pending'}</code>
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      setRoute(globalSnapshot.role === 'viewer' ? 'connect' : 'dashboard')
                    }
                  >
                    Open Session
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void disconnectActiveSession()}
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            </NoticeBanner>
          ) : null}

          {globalPendingRequest ? (
            <div style={{ marginBottom: 16 }}>
              <HostApprovalModal
                request={globalPendingRequest}
                busy={globalBusy}
                onApprove={(granted) =>
                  void handleGlobalRespond(
                    globalPendingRequest.id,
                    true,
                    granted.view,
                    granted.control,
                    granted.clipboard,
                    granted.fileTransfer,
                    granted.multiMonitor,
                  )
                }
                onReject={() =>
                  void handleGlobalRespond(
                    globalPendingRequest.id,
                    false,
                    false,
                    false,
                    false,
                    false,
                    false,
                  )
                }
              />
            </div>
          ) : null}

          {loading ? (
            <div className="card" role="status" aria-live="polite">
              Loading RemoteX desktop runtime...
            </div>
          ) : null}

          {error ? (
            <NoticeBanner tone="err">
              <strong>Runtime Error:</strong> {error}{' '}
              <button type="button" className="btn" onClick={() => void reload()}>
                Retry
              </button>
            </NoticeBanner>
          ) : null}

          {!loading && systemInfo && deviceIdentity && connectionStatus ? (
            <>
              {route === 'welcome' ? (
                <WelcomeScreen
                  systemInfo={systemInfo}
                  deviceIdentity={deviceIdentity}
                  authUser={authUser}
                  accessToken={accessToken}
                  snapshot={globalSnapshot}
                  identityBusy={identityBusy}
                  onNavigate={setRoute}
                  onConnectDevice={openConnectWithId}
                  onReload={() => void reload()}
                  onRotateKey={() => void rotateIdentityKey()}
                  onRevokeIdentity={() => void revokeIdentity()}
                  onReprovisionIdentity={() => void reprovisionIdentity()}
                />
              ) : null}
              {route === 'dashboard' ? (
                <DashboardScreen
                  systemInfo={systemInfo}
                  identity={deviceIdentity}
                  connectionStatus={connectionStatus}
                  identityBusy={identityBusy}
                  accessToken={accessToken}
                  onReload={() => void reload()}
                  onRotateKey={() => void rotateIdentityKey()}
                  onRevokeIdentity={() => void revokeIdentity()}
                  onReprovisionIdentity={() => void reprovisionIdentity()}
                  onConnectDevice={openConnectWithId}
                  onOpenPermissionSetup={() => setPermModalOpen(true)}
                />
              ) : null}
              {route === 'connect' ? (
                <ConnectScreen
                  initialTargetId={connectTargetId}
                  onInitialTargetConsumed={() => setConnectTargetId('')}
                />
              ) : null}
              {route === 'diagnostics' ? (
                <DiagnosticsScreen
                  systemInfo={systemInfo}
                  identity={deviceIdentity}
                  accessToken={accessToken}
                />
              ) : null}
              {route === 'address-book' ? (
                <AddressBookScreen accessToken={accessToken} onConnectDevice={openConnectWithId} />
              ) : null}
              {route === 'history' ? (
                <HistoryScreen
                  accessToken={accessToken}
                  localDeviceId={deviceIdentity.previewDeviceId}
                  onConnectDevice={openConnectWithId}
                />
              ) : null}
              {route === 'account' ? (
                <AccountScreen
                  user={authUser}
                  accessToken={accessToken}
                  onSignedIn={applySessionTokens}
                  onSignedOut={() => {
                    setAuthUser(null);
                    setAccessToken(null);
                    setRefreshToken(null);
                    setExpiresAt(null);
                    void clearAuthRefreshToken().catch(() => {});
                  }}
                />
              ) : null}
              {route === 'settings' ? (
                <SettingsScreen
                  theme={theme}
                  onSetTheme={setTheme}
                  systemInfo={systemInfo}
                  onNavigate={setRoute}
                />
              ) : null}
              {route === 'about' ? <AboutScreen systemInfo={systemInfo} /> : null}
            </>
          ) : null}
        </main>
      </div>

      {showPermModal ? (
        <PermissionOnboardingModal
          permissions={requiredPermissions}
          onAllowPermission={handleAllowPermission}
          onOpenSettings={openPermissionSettings}
          onRefresh={refreshSystemInfoSilently}
          onRelaunch={relaunchDesktopApp}
          onDismiss={handleDismissPermModal}
        />
      ) : null}
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <DesktopShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
