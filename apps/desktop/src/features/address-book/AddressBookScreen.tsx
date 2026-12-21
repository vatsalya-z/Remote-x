import { useEffect, useState, type FormEvent } from 'react';
import { NoticeBanner } from '../../components/NoticeBanner';
import {
  addAddressBookEntry,
  deleteAddressBookEntry,
  fetchAddressBook,
} from '../../services/controlPlaneApi';
import type { AddressBookEntryDto } from '../../types/desktop';

export function AddressBookScreen({
  accessToken,
  onConnectDevice,
}: {
  accessToken: string | null;
  onConnectDevice?: (deviceId: string) => void;
}) {
  const [entries, setEntries] = useState<AddressBookEntryDto[]>([]);
  const [search, setSearch] = useState('');
  const [targetId, setTargetId] = useState('');
  const [alias, setAlias] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async (q = search) => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAddressBook(accessToken, q);
      setEntries(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load address book.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    void fetchAddressBook(accessToken, '')
      .then((res) => setEntries(res.items))
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load address book.'))
      .finally(() => setLoading(false));
  }, [accessToken]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    try {
      await addAddressBookEntry(accessToken, {
        targetPublicDeviceId: targetId,
        alias,
        notes: notes || undefined,
      });
      setTargetId('');
      setAlias('');
      setNotes('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save device.');
    }
  };

  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">Address Book</h1>
          <p className="page-subtitle">Saved authorized devices with live Redis presence state.</p>
        </div>
      </header>

      {!accessToken ? (
        <NoticeBanner tone="info">
          Sign in on the <strong>Account</strong> screen to view and manage your saved devices.
        </NoticeBanner>
      ) : (
        <>
          {error ? <NoticeBanner tone="err">{error}</NoticeBanner> : null}

          <section className="card" style={{ marginBottom: 16 }}>
            <h2 className="card-title">Save Device</h2>
            <form onSubmit={handleAdd} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                className="input-text"
                style={{ width: 160 }}
                placeholder="9-digit Device ID"
                required
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              />
              <input
                className="input-text"
                style={{ width: 180 }}
                placeholder="Nickname / Alias"
                required
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
              />
              <input
                className="input-text"
                style={{ width: 220 }}
                placeholder="Optional notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">
                Save Device
              </button>
            </form>
          </section>

          <section className="card">
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input
                className="input-text"
                placeholder="Search alias, ID, or notes"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button
                type="button"
                className="btn"
                onClick={() => void load(search)}
                disabled={loading}
              >
                Search
              </button>
            </div>
            {entries.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                No saved devices match your filter.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {entries.map((entry) => (
                  <div
                    key={entry.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderBottom: '1px solid var(--border-subtle)',
                      paddingBottom: 8,
                    }}
                  >
                    <div>
                      <strong>{entry.alias}</strong> (<code>{entry.targetPublicDeviceId}</code>)
                      <div className="muted" style={{ fontSize: 12 }}>
                        Presence: {entry.presenceState} &bull; Last connected:{' '}
                        {entry.lastConnectedAt ?? 'Never'}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {onConnectDevice ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => onConnectDevice(entry.targetPublicDeviceId)}
                        >
                          Connect
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="btn"
                        onClick={() =>
                          void deleteAddressBookEntry(accessToken, entry.id)
                            .then(() => load())
                            .catch((err) =>
                              setError(
                                err instanceof Error ? err.message : 'Failed to remove device.',
                              ),
                            )
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
