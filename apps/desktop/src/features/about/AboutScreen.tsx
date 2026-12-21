import type { SystemInfoDto } from '../../types/desktop';

export function AboutScreen({ systemInfo }: { systemInfo: SystemInfoDto }) {
  return (
    <div>
      <header className="page-header">
        <div>
          <h1 className="page-title">About RemoteX</h1>
          <p className="page-subtitle">
            Independent commercial cross-platform remote desktop &amp; remote support software.
          </p>
        </div>
      </header>

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">Application &amp; Stack</h2>
          <dl style={{ margin: '10px 0 0', display: 'grid', rowGap: 6, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <dt className="muted">Product</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>{systemInfo.appName}</dd>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <dt className="muted">Version</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>{systemInfo.appVersion}</dd>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <dt className="muted">Desktop Shell</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>Tauri 2 + React + TypeScript + Vite</dd>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <dt className="muted">Core Engine</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>Rust Workspace (Zero C++)</dd>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <dt className="muted">Target Platforms</dt>
              <dd style={{ margin: 0, fontWeight: 600 }}>Windows 10/11, macOS 13+, Linux</dd>
            </div>
          </dl>
        </section>

        <section className="card">
          <h2 className="card-title">Phase 1 Engineering Notes</h2>
          <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 13 }} className="muted">
            {systemInfo.platformCapabilities.integrationNotes.map((note, idx) => (
              <li key={idx} style={{ marginBottom: 6 }}>
                {note}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
