import { useEffect, useState } from 'react';
import { ConnectionStatusCard } from '../../components/ConnectionStatusCard';
import { DeviceIdCard } from '../../components/DeviceIdCard';
import { HostApprovalModal } from '../../components/HostApprovalModal';
import { NoticeBanner } from '../../components/NoticeBanner';
import {
  API_URL_UPDATED_EVENT,
  clearCustomApiUrlOverride,
  deriveWsSignalingUrl,
  discoverLiveServerEndpoint,
  getApiBaseUrl,
  isCustomApiUrlOverride,
  setApiBaseUrl,
} from '../../services/controlPlaneApi';
import {
  disconnectActiveSession,
  extractErrorMessage,
  fetchHardwareProfile,
  fetchLiveSessionTelemetry,
  fetchNativeDisplays,
  isTauriRuntime,
  openPermissionSettings,
  registerAndConnectSignaling,
  requestAccessibilityPermission,
  requestScreenRecordingPermission,
  respondConnectionRequestNative,
  sendSessionFile,
  setHostClipboardEnabled,
  setHostFileTransferEnabled,
  setHostRemoteInputEnabled,
  switchSessionDisplay,
  triggerEmergencyInputStop,
} from '../../services/tauriBridge';
import type {
  ConnectionStatusDto,
  HardwareProfileDto,
  NativeDisplayDto,
  PreviewDeviceIdentityDto,
  SessionRuntimeSnapshotDto,
  SystemInfoDto,
} from '../../types/desktop';

export function DashboardScreen({
  systemInfo,
  identity,
  connectionStatus,
  identityBusy = false,
  accessToken = null,
  onReload,
  onRotateKey,
  onRevokeIdentity,
  onReprovisionIdentity,
  onConnectDevice,
}: {
  systemInfo: SystemInfoDto;
  identity: PreviewDeviceIdentityDto;
  connectionStatus: ConnectionStatusDto;
  identityBusy?: boolean;
  accessToken?: string | null;
  onReload: () => void;
  onRotateKey?: () => void;
  onRevokeIdentity?: () => void;
  onReprovisionIdentity?: () => void;
  onConnectDevice?: (deviceId: string) => void;
}) {
  const defaultDeviceName =
    systemInfo.os === 'windows'
      ? 'RemoteX Windows'
      : systemInfo.os === 'linux'
        ? 'RemoteX Linux'
        : 'RemoteX Mac';
  const [hw, setHw] = useState<HardwareProfileDto | null>(null);
  const [displays, setDisplays] = useState<NativeDisplayDto[]>([]);
  const [selectedDisplayId, setSelectedDisplayId] = useState<number>(0);
  const [apiUrl, setApiUrl] = useState(() => getApiBaseUrl());
  const [wsUrl, setWsUrl] = useState(() => deriveWsSignalingUrl(getApiBaseUrl()));
  const [deviceName, setDeviceName] = useState(defaultDeviceName);
  const [icePolicy, setIcePolicy] = useState<'all' | 'relay'>('all');
  const [snapshot, setSnapshot] = useState<SessionRuntimeSnapshotDto | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const nativeActive = isTauriRuntime();

  useEffect(() => {
    if (!nativeActive) return;
    void fetchHardwareProfile().then((profile) => {
      setHw(profile);
      if (profile) {
        setDeviceName((cur) =>
          cur === defaultDeviceName ? `${profile.chip} (${profile.model})` : cur,
        );
      }
    });
    void fetchNativeDisplays()
      .then((list) => {
        setDisplays(list);
        const primary = list.find((d) => d.isPrimary) ?? list[0];
        if (primary) setSelectedDisplayId(primary.id);
      })
      .catch(() => {});
  }, [nativeActive, defaultDeviceName]);

  useEffect(() => {
    if (!nativeActive) return;
    const timer = window.setInterval(() => {
      void fetchLiveSessionTelemetry()
        .then((s) => {
          if (s) setSnapshot(s);
        })
        .catch(() => {});
    }, 1000);
    return () => window.clearInterval(timer);
  }, [nativeActive]);

  useEffect(() => {
    const syncUrl = () => {
      const latest = getApiBaseUrl();
      setApiUrl(latest);
      setWsUrl(deriveWsSignalingUrl(latest));
    };
    window.addEventListener(API_URL_UPDATED_EVENT, syncUrl);
    return () => window.removeEventListener(API_URL_UPDATED_EVENT, syncUrl);
  }, []);

  const handleAutoDetectServer = async () => {
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      clearCustomApiUrlOverride();
      const found = await discoverLiveServerEndpoint({ force: true });
      if (!found) {
        setActionError('Could not reach auto-discovery endpoint. Check internet connection.');
        return;
      }
      setApiUrl(found.apiBaseUrl);
      setWsUrl(found.wsUrl);
      setActionMessage(`Synced to latest RemoteX server: ${found.apiBaseUrl}`);
    } finally {
      setActionBusy(false);
    }
  };

  const handleGoOnline = async () => {
    if (!accessToken) {
      setActionError('Sign in on the Account screen before registering this device.');
      return;
    }
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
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
        deviceName,
      });
      setActionMessage(`Registered and online as Device ID ${reg.publicDeviceId}.`);
      onReload();
    } catch (err) {
      setActionError(extractErrorMessage(err, 'Failed to register and connect.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleApproveRequest = async (
    requestId: string,
    approve: boolean,
    allowView: boolean,
    allowControl: boolean,
    allowClipboard: boolean,
    allowFileTransfer: boolean,
    allowMultiMonitor: boolean,
  ) => {
    setActionBusy(true);
    setActionError(null);
    try {
      const next = await respondConnectionRequestNative({
        requestId,
        approve,
        allowView,
        allowControl,
        allowClipboard,
        allowFileTransfer,
        allowMultiMonitor,
        displayId: selectedDisplayId,
        icePolicy,
      });
      setSnapshot(next);
      setActionMessage(approve ? 'Session approved.' : 'Session rejected.');
    } catch (err) {
      setActionError(extractErrorMessage(err, 'Failed to respond to request.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleHostSendFile = async (file: File | undefined) => {
    if (!file) return;
    setActionError(null);
    try {
      await sendSessionFile(file);
      setActionMessage(`Sent file "${file.name}".`);
    } catch (err) {
      setActionError(extractErrorMessage(err, 'File transfer failed.'));
    }
  };

  const pendingRequest =
    snapshot?.incomingRequests.find((r) => {
      const exp = Date.parse(r.expiresAt);
      return !Number.isFinite(exp) || exp > Date.now();
    }) ?? null;

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Device Dashboard</h1>
          <p className="page-subtitle">
            Local device identity, secure keystore readiness, host approval, and native OS adapter
            status.
          </p>
        </div>
        <button type="button" className="btn" onClick={onReload}>
          Refresh Status
        </button>
      </header>

      {hw ? (
        <NoticeBanner tone="info">
          <strong>Detected Hardware:</strong> {hw.chip} ({hw.model}) &bull;{' '}
          {hw.totalRamGb.toFixed(1)} GB RAM &bull; {hw.osName} {hw.osVersion} ({hw.osBuild}) &bull;{' '}
          {hw.arch}
        </NoticeBanner>
      ) : (
        <NoticeBanner tone="info">
          Sub-Phase 2.1 Device Identity &amp; Keystore verified on macOS Apple Keychain; run inside
          Tauri desktop runtime for live Mac-to-Mac sessions.
        </NoticeBanner>
      )}

      {actionMessage ? <NoticeBanner tone="ok">{actionMessage}</NoticeBanner> : null}
      {actionError ? <NoticeBanner tone="err">{actionError}</NoticeBanner> : null}
      {snapshot?.lastError && snapshot.lastError !== actionError ? (
        <NoticeBanner tone="err">
          <strong>Session Error:</strong> {snapshot.lastError}
        </NoticeBanner>
      ) : null}

      {pendingRequest ? (
        <div style={{ marginBottom: 16 }}>
          <HostApprovalModal
            request={pendingRequest}
            busy={actionBusy}
            onApprove={(granted) =>
              void handleApproveRequest(
                pendingRequest.id,
                true,
                granted.view,
                granted.control,
                granted.clipboard,
                granted.fileTransfer,
                granted.multiMonitor,
              )
            }
            onReject={() =>
              void handleApproveRequest(pendingRequest.id, false, false, false, false, false, false)
            }
          />
        </div>
      ) : null}

      {snapshot && snapshot.sessionState !== 'idle' && snapshot.role === 'host' ? (
        <section
          className="card"
          style={{
            borderColor:
              snapshot.sessionState === 'error'
                ? '#ef4444'
                : snapshot.sessionState === 'active'
                  ? '#22c55e'
                  : '#f59e0b',
            borderWidth: 2,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="card-title">Active Host Session ({snapshot.sessionState})</h2>
            <span className="badge badge-ok">
              SAS: <code>{snapshot.visualSas ?? 'pending'}</code>
            </span>
          </div>
          <p style={{ fontSize: 13, margin: '8px 0' }}>
            Viewer: <code>{snapshot.peerDeviceId ?? 'unknown'}</code> &bull; Candidate:{' '}
            <code>
              {snapshot.localCandidateType ?? '?'} ({snapshot.localCandidateAddr ?? '?'}) ↔{' '}
              {snapshot.remoteCandidateType ?? '?'} ({snapshot.remoteCandidateAddr ?? '?'})
            </code>
          </p>
          <p className="muted" style={{ fontSize: 12, margin: '4px 0 12px' }}>
            {snapshot.videoWidth}x{snapshot.videoHeight} @ {snapshot.fps.toFixed(1)} FPS &bull; Enc:{' '}
            {snapshot.encodeLatencyMs.toFixed(2)}ms (HW:{String(snapshot.encoderHwActive)}) &bull;
            RTT: {snapshot.rttMs !== null ? `${snapshot.rttMs.toFixed(1)}ms` : 'n/a'} &bull; Drops:{' '}
            {snapshot.framesDropped} &bull; RSS: {snapshot.processRssMb.toFixed(1)} MB &bull; CPU:{' '}
            {snapshot.processCpuPercent.toFixed(1)}%
          </p>
          <div className="row-actions" style={{ flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={snapshot.remoteInputEnabled}
                onChange={(e) => void setHostRemoteInputEnabled(e.target.checked)}
              />
              Allow Remote Mouse &amp; Keyboard
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={snapshot.clipboardSyncActive}
                onChange={(e) => void setHostClipboardEnabled(e.target.checked)}
              />
              Clipboard Sync
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={snapshot.fileTransferActive}
                onChange={(e) => void setHostFileTransferEnabled(e.target.checked)}
              />
              File Transfer
            </label>
            {snapshot.fileTransferActive ? (
              <label className="btn" style={{ cursor: 'pointer' }}>
                Send File
                <input
                  type="file"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleHostSendFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            ) : null}
            <button type="button" className="btn" onClick={() => void triggerEmergencyInputStop()}>
              Emergency Stop Input
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void disconnectActiveSession()}
            >
              Disconnect Session
            </button>
          </div>
          {snapshot.lastClipboardSync || snapshot.fileTransferStatus ? (
            <p className="muted" style={{ fontSize: 12, margin: '8px 0 0' }}>
              {snapshot.lastClipboardSync ? `Clipboard: ${snapshot.lastClipboardSync}` : ''}
              {snapshot.lastClipboardSync && snapshot.fileTransferStatus ? ' • ' : ''}
              {snapshot.fileTransferStatus ?? ''}
            </p>
          ) : null}
          {snapshot.receivedFiles.length > 0 ? (
            <div style={{ marginTop: 8, fontSize: 12 }}>
              <strong>Received Files (~/Downloads/RemoteX Received):</strong>
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                {snapshot.receivedFiles.map((f) => (
                  <li key={`${f.receivedAt}-${f.fileName}`}>
                    {f.fileName} ({f.sizeBytes} bytes) &bull; SHA-256:{' '}
                    {f.sha256Verified ? 'verified' : 'failed'}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="grid-2">
        <DeviceIdCard
          identity={identity}
          busy={identityBusy}
          onRegeneratePreview={onReload}
          onRotateKey={onRotateKey}
          onRevokeIdentity={onRevokeIdentity}
          onReprovisionIdentity={onReprovisionIdentity}
        />
        <ConnectionStatusCard
          status={connectionStatus}
          liveSignalingState={snapshot?.signalingState}
          liveSessionState={snapshot?.sessionState}
        />
      </div>

      {nativeActive ? (
        <section className="card" style={{ marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="card-title">
              Host Control Plane &amp; {systemInfo.os === 'macos' ? 'macOS' : 'OS'} Permissions
            </h2>
            <span
              className={`badge ${snapshot?.signalingState === 'online' ? 'badge-ok' : 'badge-warn'}`}
            >
              Signaling: {snapshot?.signalingState ?? 'disconnected'}
            </span>
          </div>
          <div className="grid-2" style={{ marginTop: 10, gap: 10 }}>
            <label style={{ fontSize: 12 }}>
              API Base URL
              <input
                className="input-text"
                value={apiUrl}
                onChange={(e) => {
                  const next = e.target.value;
                  setApiUrl(next);
                  setApiBaseUrl(next, { manual: true });
                  setWsUrl(deriveWsSignalingUrl(next));
                }}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              WebSocket Signaling URL
              <input
                className="input-text"
                value={wsUrl}
                onChange={(e) => setWsUrl(e.target.value)}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              Device Label
              <input
                className="input-text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
              />
            </label>
            <label style={{ fontSize: 12 }}>
              Capture Display &amp; ICE Mode
              <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 8 }}>
                <select
                  className="input-text"
                  style={{ minWidth: 0, width: '100%' }}
                  value={selectedDisplayId}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    setSelectedDisplayId(id);
                    if (snapshot?.role === 'host' && snapshot.sessionState !== 'idle') {
                      void switchSessionDisplay(id);
                    }
                  }}
                >
                  {displays.length === 0 ? <option value={0}>Primary Display</option> : null}
                  {displays.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.physicalWidth}x{d.physicalHeight} @{d.scaleFactor.toFixed(1)}x)
                    </option>
                  ))}
                </select>
                <select
                  className="input-text"
                  style={{ minWidth: 0, width: '100%' }}
                  value={icePolicy}
                  onChange={(e) => setIcePolicy(e.target.value as 'all' | 'relay')}
                >
                  <option value="all">LAN P2P (All)</option>
                  <option value="relay">Forced TURN Relay</option>
                </select>
              </div>
            </label>
          </div>
          <div className="row-actions" style={{ marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={actionBusy}
              onClick={() => void handleGoOnline()}
            >
              Register &amp; Go Online
            </button>
            <button
              type="button"
              className="btn"
              disabled={actionBusy}
              onClick={() => void handleAutoDetectServer()}
            >
              Auto-Detect Server
            </button>
            {systemInfo.os === 'macos' ? (
              <>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void requestScreenRecordingPermission().then(async (granted) => {
                      if (granted !== true) {
                        await openPermissionSettings('macos_screen_recording').catch(() => {});
                      }
                      onReload();
                    })
                  }
                >
                  Request Screen Permission
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void requestAccessibilityPermission().then(async (granted) => {
                      if (granted !== true) {
                        await openPermissionSettings('macos_accessibility').catch(() => {});
                      }
                      onReload();
                    })
                  }
                >
                  Request Accessibility Permission
                </button>
              </>
            ) : null}
          </div>
          {snapshot && snapshot.registeredDevices.length > 0 ? (
            <div style={{ marginTop: 12, fontSize: 12 }}>
              <strong>Registered Devices ({snapshot.registeredDevices.length}):</strong>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {snapshot.registeredDevices.map((d) => {
                  const localDigits = identity.previewDeviceId.replace(/\s+/g, '');
                  const targetDigits = d.publicDeviceId.replace(/\s+/g, '');
                  const canConnect =
                    Boolean(onConnectDevice) && !d.isRevoked && targetDigits !== localDigits;
                  return (
                    <li
                      key={d.deviceUuid}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        marginBottom: 4,
                      }}
                    >
                      <span>
                        {d.deviceName} — <code>{d.publicDeviceId}</code>{' '}
                        {d.isRevoked ? '(Revoked)' : '(Active)'}
                      </span>
                      {canConnect && onConnectDevice ? (
                        <button
                          type="button"
                          className="btn"
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() => onConnectDevice(d.publicDeviceId)}
                        >
                          Connect
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
