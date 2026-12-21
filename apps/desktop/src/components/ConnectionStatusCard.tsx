import type { ConnectionStatusDto } from '../types/desktop';

export function ConnectionStatusCard({
  status,
  liveSignalingState,
  liveSessionState,
}: {
  status: ConnectionStatusDto;
  liveSignalingState?: string;
  liveSessionState?: string;
}) {
  const effectiveSignaling = liveSignalingState ?? status.signalingState;
  const effectiveSession = liveSessionState ?? status.sessionState;

  const badgeTone = !status.remoteConnectionsImplemented
    ? 'badge-warn'
    : effectiveSession === 'active' || effectiveSignaling === 'online'
      ? 'badge-ok'
      : 'badge-warn';

  const badgeLabel = !status.remoteConnectionsImplemented
    ? 'Not Implemented Yet'
    : effectiveSession === 'active'
      ? 'Session Active'
      : effectiveSignaling === 'online'
        ? 'Online'
        : effectiveSignaling === 'connecting' || effectiveSignaling === 'reconnecting'
          ? 'Connecting'
          : 'Ready (Offline)';

  return (
    <section className="card" aria-labelledby="conn-status-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="conn-status-heading" className="card-title">
          Connection Status
        </h2>
        <span className={`badge ${badgeTone}`}>{badgeLabel}</span>
      </div>
      <dl style={{ margin: '10px 0 0', display: 'grid', rowGap: 6, fontSize: 13 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <dt className="muted">Session State</dt>
          <dd style={{ margin: 0, fontWeight: 600 }}>{effectiveSession}</dd>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <dt className="muted">Signaling Plane</dt>
          <dd style={{ margin: 0, fontWeight: 600 }}>{effectiveSignaling}</dd>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <dt className="muted">Remote Transport</dt>
          <dd style={{ margin: 0, fontWeight: 600 }}>
            {status.remoteConnectionsImplemented ? 'Ready' : 'Disabled (Phase 1)'}
          </dd>
        </div>
      </dl>
      <p className="muted" style={{ margin: '10px 0 0', fontSize: 12 }}>
        {status.summary}
      </p>
    </section>
  );
}
