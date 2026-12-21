import type { PlatformCapabilitiesDto } from '../types/desktop';

function stateBadgeClass(state: string): string {
  if (state === 'supported') return 'badge badge-ok';
  if (state === 'not_implemented' || state === 'permission_required') return 'badge badge-warn';
  return 'badge';
}

export function CapabilityMatrix({ capabilities }: { capabilities: PlatformCapabilitiesDto }) {
  return (
    <section className="card" aria-labelledby="cap-matrix-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="cap-matrix-heading" className="card-title">
          Platform Adapter Capabilities ({capabilities.adapterName})
        </h2>
        <span className="badge">{capabilities.displayServer}</span>
      </div>

      <table className="capability-table" style={{ marginTop: 10 }}>
        <thead>
          <tr>
            <th>Capability</th>
            <th>Status</th>
            <th>Engineering Detail</th>
          </tr>
        </thead>
        <tbody>
          {capabilities.capabilities.map((cap) => (
            <tr key={cap.key}>
              <td>
                <strong>{cap.label}</strong>
              </td>
              <td>
                <span className={stateBadgeClass(cap.state)}>{cap.state}</span>
              </td>
              <td className="muted">{cap.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {capabilities.permissionsRequired.length > 0 ? (
        <div style={{ marginTop: 14 }}>
          <h3 style={{ margin: '0 0 6px', fontSize: 13 }}>OS Permission Requirements</h3>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12 }} className="muted">
            {capabilities.permissionsRequired.map((perm) => (
              <li key={perm.id}>
                <strong>{perm.label}:</strong> {perm.detail}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
