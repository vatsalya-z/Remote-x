import { useEffect, useRef, useState, type FormEvent } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import {
  RemoteVideoCanvas,
  detectVideoRendererTier,
  type RemoteVideoCanvasHandle,
  type VideoRendererTier,
} from '../../components/RemoteVideoCanvas';
import {
  disconnectActiveSession,
  extractErrorMessage,
  fetchLiveSessionTelemetry,
  isTauriRuntime,
  requestSessionKeyframe,
  sendSessionFile,
  sendViewerInputEvent,
  setSessionQuality,
  startViewerSessionNative,
  submitConnectionRequest,
  subscribeViewerVideo,
  switchSessionDisplay,
  type SessionQualityMode,
} from '../../services/tauriBridge';
import type { ConnectionAttemptResponse, SessionRuntimeSnapshotDto } from '../../types/desktop';

export function ConnectScreen({
  initialTargetId = '',
  onInitialTargetConsumed,
}: {
  initialTargetId?: string;
  onInitialTargetConsumed?: () => void;
} = {}) {
  const [targetId, setTargetId] = useState(initialTargetId);
  const [requestControl, setRequestControl] = useState(false);
  const [requestClipboard, setRequestClipboard] = useState(true);
  const [requestFileTransfer, setRequestFileTransfer] = useState(true);
  const [icePolicy, setIcePolicy] = useState<'all' | 'relay'>('all');
  const [fileBusy, setFileBusy] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [remoteDisplayId, setRemoteDisplayId] = useState(0);
  const [qualityMode, setQualityMode] = useState<SessionQualityMode>('balanced');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ConnectionAttemptResponse | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [rendererNotice, setRendererNotice] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<SessionRuntimeSnapshotDto | null>(null);
  const [_rendererTier, setRendererTier] = useState<VideoRendererTier>(() =>
    detectVideoRendererTier(),
  );
  const canvasRef = useRef<RemoteVideoCanvasHandle | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const requestedActiveIdrRef = useRef<string | null>(null);

  useEffect(() => {
    if (!initialTargetId) return;
    setTargetId(initialTargetId);
    setValidationError(null);
    setResult(null);
    onInitialTargetConsumed?.();
  }, [initialTargetId, onInitialTargetConsumed]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = () => {
    if (!stageRef.current) return;
    if (document.fullscreenElement === stageRef.current) {
      void document.exitFullscreen?.();
    } else {
      void stageRef.current.requestFullscreen?.();
    }
  };

  const nativeActive = isTauriRuntime();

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
    if (!nativeActive) return;
    if (snapshot?.role !== 'viewer' || snapshot.sessionState !== 'active') {
      requestedActiveIdrRef.current = null;
      return;
    }
    const key = snapshot.sessionId ?? 'active';
    if (requestedActiveIdrRef.current === key) return;
    requestedActiveIdrRef.current = key;
    void requestSessionKeyframe();
  }, [nativeActive, snapshot?.role, snapshot?.sessionState, snapshot?.sessionId]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setValidationError(null);
    setResult(null);
    setQualityMode('balanced');
    setSubmitting(true);

    try {
      if (nativeActive) {
        const detected = detectVideoRendererTier();
        setRendererTier(detected);
        const mode = detected === 'webcodecs' ? 'webcodecs' : 'webgl2-nv12';
        await subscribeViewerVideo(mode, (bytes) => {
          canvasRef.current?.submitBinaryPacket(bytes);
        });
        const snap = await startViewerSessionNative({
          targetDeviceId: targetId,
          requestControl,
          requestClipboard,
          requestFileTransfer,
          icePolicy,
        });
        setSnapshot(snap);
      } else {
        const response = await submitConnectionRequest(targetId);
        setResult(response);
      }
    } catch (err) {
      setValidationError(extractErrorMessage(err, 'Unable to initiate remote session.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecoderFallback = (reason: string) => {
    void subscribeViewerVideo('webgl2-nv12', (bytes) => {
      canvasRef.current?.submitBinaryPacket(bytes);
    });
    void requestSessionKeyframe();
    setRendererNotice(`Using hardware VideoToolbox + WebGL2 renderer (${reason}).`);
  };

  const inViewerSession =
    nativeActive &&
    snapshot !== null &&
    snapshot.role === 'viewer' &&
    snapshot.sessionState !== 'idle';

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Connect to Remote Device</h1>
          <p className="page-subtitle">
            {nativeActive
              ? 'Enter a registered 9-digit RemoteX Device ID to request an approved Mac-to-Mac session.'
              : 'Enter a 9-digit RemoteX Device ID. Remote connections are not implemented yet.'}
          </p>
        </div>
        <span className={`badge ${inViewerSession ? 'badge-ok' : 'badge-warn'}`}>
          {inViewerSession
            ? `Viewer: ${snapshot.sessionState}`
            : nativeActive
              ? 'Native Ready'
              : 'Phase 1 Guarded'}
        </span>
      </header>

      {!nativeActive ? (
        <NoticeBanner tone="warn">
          <strong>Notice:</strong> Submitting a Device ID validates formatting via the Rust{' '}
          <code>remotex-device-identity</code> parser and returns an explicit{' '}
          <code>NOT_IMPLEMENTED</code> response. No fake connection will be established.
        </NoticeBanner>
      ) : null}

      {nativeActive && snapshot?.signalingState !== 'online' ? (
        <NoticeBanner tone="warn">
          <strong>Signaling is {snapshot?.signalingState ?? 'disconnected'}:</strong> Open{' '}
          <strong>Dashboard</strong> and click <strong>Register &amp; Go Online</strong> on{' '}
          <strong>both Macs</strong> before clicking Request Connection.
        </NoticeBanner>
      ) : null}

      <section className="card" style={{ maxWidth: 620 }}>
        <h2 className="card-title">Remote Device Handle</h2>
        <form onSubmit={handleSubmit}>
          <label
            htmlFor="remote-device-id"
            style={{ display: 'block', marginBottom: 6, fontSize: 13 }}
          >
            9-Digit Device ID (e.g. 482 910 334)
          </label>
          <input
            id="remote-device-id"
            className="input-text"
            type="text"
            inputMode="numeric"
            placeholder="482 910 334"
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            aria-describedby="connect-help"
          />
          <p id="connect-help" className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            Must be 9 ASCII digits (<code>100000000</code>–<code>999999999</code>). Spaces are
            ignored automatically.
          </p>
          {nativeActive ? (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 14,
                alignItems: 'center',
                marginTop: 10,
              }}
            >
              <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={requestControl}
                  onChange={(e) => setRequestControl(e.target.checked)}
                />
                Remote Input
              </label>
              <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={requestClipboard}
                  onChange={(e) => setRequestClipboard(e.target.checked)}
                />
                Clipboard Sync
              </label>
              <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={requestFileTransfer}
                  onChange={(e) => setRequestFileTransfer(e.target.checked)}
                />
                File Transfer
              </label>
              <select
                className="input-text"
                style={{ width: 210 }}
                value={icePolicy}
                onChange={(e) => setIcePolicy(e.target.value as 'all' | 'relay')}
              >
                <option value="all">Same Wi-Fi Direct P2P</option>
                <option value="relay">Forced Coturn TURN Relay</option>
              </select>
            </div>
          ) : null}
          <div className="row-actions">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Connecting...' : 'Request Connection'}
            </button>
            {inViewerSession ? (
              <button type="button" className="btn" onClick={() => void disconnectActiveSession()}>
                Disconnect
              </button>
            ) : null}
          </div>
        </form>

        {validationError ? (
          <div
            className="banner banner-err"
            role="alert"
            style={{ marginTop: 14, marginBottom: 0 }}
          >
            {validationError}
          </div>
        ) : null}

        {result ? (
          <div
            className="banner banner-warn"
            role="status"
            style={{ marginTop: 14, marginBottom: 0 }}
          >
            <strong>{result.code}:</strong> {result.message}
          </div>
        ) : null}
      </section>

      {nativeActive && snapshot ? (
        <section className="card" style={{ marginTop: 16 }}>
          {rendererNotice ? <NoticeBanner tone="info">{rendererNotice}</NoticeBanner> : null}
          {snapshot.lastError ? (
            <NoticeBanner tone="err">
              <strong>Session Error:</strong> {snapshot.lastError}
            </NoticeBanner>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="card-title">Remote Display &amp; Quality Telemetry</h2>
            <span className="badge badge-ok" data-testid="viewer-sas-badge">
              Auth Code (SAS): <code>{snapshot.visualSas ?? 'pending'}</code>
            </span>
          </div>
          <p className="muted" style={{ fontSize: 12, margin: '6px 0 10px' }}>
            ICE: <code>{snapshot.localCandidateType ?? '?'}</code> (
            {snapshot.localCandidateAddr ?? '?'}) ↔{' '}
            <code>{snapshot.remoteCandidateType ?? '?'}</code> (
            {snapshot.remoteCandidateAddr ?? '?'}) &bull; {snapshot.videoWidth}x
            {snapshot.videoHeight} @ {snapshot.fps.toFixed(1)} FPS &bull; Dec:{' '}
            {snapshot.decodeLatencyMs.toFixed(2)}ms (HW:{String(snapshot.decoderHwActive)}) &bull;
            RTT: {snapshot.rttMs !== null ? `${snapshot.rttMs.toFixed(1)}ms` : 'n/a'} &bull; Jitter:{' '}
            {snapshot.jitterMs.toFixed(2)}ms &bull; Lost: {snapshot.rtpPacketsLost} &bull; RSS:{' '}
            {snapshot.processRssMb.toFixed(1)} MB
          </p>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'center',
              marginBottom: 10,
              fontSize: 12,
            }}
          >
            <span className={`badge ${snapshot.clipboardSyncActive ? 'badge-ok' : 'badge-warn'}`}>
              Clipboard: {snapshot.clipboardSyncActive ? 'Active' : 'Off'}
            </span>
            <span className={`badge ${snapshot.fileTransferActive ? 'badge-ok' : 'badge-warn'}`}>
              File Transfer: {snapshot.fileTransferActive ? 'Active' : 'Off'}
            </span>
            {snapshot.fileTransferActive ? (
              <label
                className="btn"
                style={{ cursor: fileBusy ? 'wait' : 'pointer', padding: '4px 10px' }}
              >
                {fileBusy ? 'Sending...' : 'Send File'}
                <input
                  type="file"
                  style={{ display: 'none' }}
                  disabled={fileBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setFileBusy(true);
                    setValidationError(null);
                    void sendSessionFile(file)
                      .catch((err) =>
                        setValidationError(extractErrorMessage(err, 'File transfer failed.')),
                      )
                      .finally(() => setFileBusy(false));
                  }}
                />
              </label>
            ) : null}
            {snapshot.sessionState === 'active' ? (
              <>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 10px' }}
                  onClick={() => void requestSessionKeyframe()}
                >
                  Refresh Screen
                </button>
                <select
                  className="input-text"
                  style={{ width: 178, padding: '4px 8px', fontSize: 12 }}
                  aria-label="Video Quality"
                  value={qualityMode}
                  onChange={(e) => {
                    const next = e.target.value as SessionQualityMode;
                    setQualityMode(next);
                    void setSessionQuality(next);
                  }}
                >
                  <option value="balanced">Quality: Balanced (1080p)</option>
                  <option value="hd">Quality: Sharp HD (Text)</option>
                  <option value="speed">Quality: Speed (720p)</option>
                </select>
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '4px 10px' }}
                  onClick={handleToggleFullscreen}
                >
                  {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                </button>
                {snapshot.grantedPermissions?.multiMonitor ? (
                  <select
                    className="input-text"
                    style={{ width: 130, padding: '4px 8px', fontSize: 12 }}
                    aria-label="Remote Monitor"
                    value={remoteDisplayId}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setRemoteDisplayId(next);
                      void switchSessionDisplay(next);
                    }}
                  >
                    <option value={0}>Primary Display</option>
                    <option value={1}>Display 1</option>
                    <option value={2}>Display 2</option>
                  </select>
                ) : null}
              </>
            ) : null}
            {snapshot.lastClipboardSync ? (
              <span className="muted">Clipboard: {snapshot.lastClipboardSync}</span>
            ) : null}
            {snapshot.fileTransferStatus ? (
              <span className="muted">{snapshot.fileTransferStatus}</span>
            ) : null}
          </div>
          {snapshot.receivedFiles.length > 0 ? (
            <div style={{ marginBottom: 10, fontSize: 12 }}>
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
          {snapshot.remoteInputEnabled ? (
            <p className="muted" style={{ fontSize: 12, margin: '0 0 8px' }}>
              Remote control active &mdash; click inside the screen to focus &bull; Double-click
              opens files &bull; Drag to move/select &bull; Shift/Cmd/Ctrl shortcuts forwarded
            </p>
          ) : null}
          <div
            ref={stageRef}
            style={{
              width: '100%',
              height: isFullscreen ? '100vh' : 480,
              borderRadius: isFullscreen ? 0 : 8,
              overflow: 'hidden',
              background: '#0b1020',
            }}
          >
            <RemoteVideoCanvas
              ref={canvasRef}
              displayId={remoteDisplayId}
              inputEnabled={Boolean(snapshot.remoteInputEnabled)}
              onRendererSelected={setRendererTier}
              onInputEvent={(ev, reliable) => void sendViewerInputEvent(ev, reliable)}
              onDecoderFallback={handleDecoderFallback}
              onRequestKeyframe={() => void requestSessionKeyframe()}
              telemetry={{
                decodeMs: snapshot.decodeLatencyMs,
                fps: snapshot.fps,
              }}
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}
