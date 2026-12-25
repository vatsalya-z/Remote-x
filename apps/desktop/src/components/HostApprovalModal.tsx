import { useEffect, useState } from 'react';
import type { IncomingConnectionRequestDto, SessionPermissionsDto } from '../types/desktop';

export function HostApprovalModal({
  request,
  busy = false,
  onApprove,
  onReject,
}: {
  request: IncomingConnectionRequestDto;
  busy?: boolean;
  onApprove: (granted: SessionPermissionsDto) => void;
  onReject: () => void;
}) {
  // Least-privilege defaults: viewing follows request; elevated permissions default OFF until host checks
  const [view, setView] = useState(request.requestedCapabilities.view);
  const [control, setControl] = useState(false);
  const [clipboard, setClipboard] = useState(false);
  const [fileTransfer, setFileTransfer] = useState(false);
  const [multiMonitor, setMultiMonitor] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const expiresMs = Date.parse(request.expiresAt);
  const remainingSec = Number.isFinite(expiresMs)
    ? Math.max(0, Math.ceil((expiresMs - nowMs) / 1000))
    : 0;
  const expired = Number.isFinite(expiresMs) && remainingSec === 0;

  return (
    <section
      className="card"
      role="dialog"
      aria-modal="true"
      aria-labelledby="host-approval-title"
      style={{ borderColor: expired ? '#dc2626' : '#f59e0b', borderWidth: 2 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="host-approval-title" className="card-title">
          Incoming Remote Connection Request
        </h2>
        <span className={`badge ${expired ? 'badge-err' : 'badge-warn'}`}>
          {expired ? 'Expired' : `${remainingSec}s left`}
        </span>
      </div>
      <p style={{ margin: '6px 0 12px', fontSize: 13 }}>
        Device <strong>{request.requesterDeviceName}</strong> (ID{' '}
        <code>{request.requesterPublicDeviceId}</code>) is requesting a remote session.{' '}
        {expired
          ? 'This request has expired — ask the partner to reconnect.'
          : `Expires at ${new Date(request.expiresAt).toLocaleTimeString()}.`}
      </p>

      <div style={{ display: 'grid', gap: 6, fontSize: 13, marginBottom: 12 }}>
        <label>
          <input type="checkbox" checked={view} onChange={(e) => setView(e.target.checked)} /> Allow
          Screen Viewing
        </label>
        <label>
          <input type="checkbox" checked={control} onChange={(e) => setControl(e.target.checked)} />{' '}
          Allow Mouse &amp; Keyboard Control (Default Disabled)
        </label>
        <label>
          <input
            type="checkbox"
            checked={clipboard}
            onChange={(e) => setClipboard(e.target.checked)}
          />{' '}
          Allow Clipboard Sync
        </label>
        <label>
          <input
            type="checkbox"
            checked={fileTransfer}
            onChange={(e) => setFileTransfer(e.target.checked)}
          />{' '}
          Allow File Transfer
        </label>
        <label>
          <input
            type="checkbox"
            checked={multiMonitor}
            onChange={(e) => setMultiMonitor(e.target.checked)}
          />{' '}
          Allow Multi-Monitor Switching
        </label>
      </div>

      <div className="row-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || expired}
          onClick={() => onApprove({ view, control, clipboard, fileTransfer, multiMonitor })}
        >
          Approve Session
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onReject}>
          {expired ? 'Dismiss' : 'Reject'}
        </button>
      </div>
    </section>
  );
}
