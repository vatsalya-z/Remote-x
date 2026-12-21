import { useCallback, useEffect, useState } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import { fetchSessionHistory } from '../../services/controlPlaneApi';
import type { SessionHistoryItemDto } from '../../types/desktop';

export function HistoryScreen({
  accessToken,
  localDeviceId = null,
  onConnectDevice,
}: {
  accessToken: string | null;
  localDeviceId?: string | null;
  onConnectDevice?: (deviceId: string) => void;
}) {
  const [items, setItems] = useState<SessionHistoryItemDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchSessionHistory(accessToken);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch session history.');
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  const localDigits = localDeviceId?.replace(/\s+/g, '') ?? '';

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Session History</h1>
          <p className="page-subtitle">
            Metadata-only audit timeline (no screenshots, keystrokes, clipboard, or file contents).
          </p>
        </div>
        {accessToken ? (
          <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        ) : null}
      </header>

      {!accessToken ? (
        <NoticeBanner tone="info">
          Sign in on the <strong>Account</strong> screen to view authorized connection history.
        </NoticeBanner>
      ) : (
        <>
          {error ? <NoticeBanner tone="err">{error}</NoticeBanner> : null}
          <section className="card">
            {items.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                No recorded remote sessions for this account yet.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {items.map((s) => {
                  const hostDigits = s.hostPublicDeviceId.replace(/\s+/g, '');
                  const reconnectId =
                    localDigits && hostDigits === localDigits
                      ? s.viewerPublicDeviceId
                      : s.hostPublicDeviceId;
                  return (
                    <div
                      key={s.sessionId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        borderBottom: '1px solid var(--border-subtle)',
                        paddingBottom: 8,
                      }}
                    >
                      <div>
                        <strong>
                          {s.viewerPublicDeviceId} &rarr; {s.hostPublicDeviceId}
                        </strong>
                        <div className="muted" style={{ fontSize: 12 }}>
                          Started: {new Date(s.startedAt).toLocaleString()} &bull; Duration:{' '}
                          {s.durationMs !== null ? `${Math.round(s.durationMs / 1000)}s` : 'Active'}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <span className="badge">{s.status}</span>
                        {onConnectDevice && reconnectId ? (
                          <button
                            type="button"
                            className="btn"
                            onClick={() => onConnectDevice(reconnectId)}
                          >
                            Reconnect
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
