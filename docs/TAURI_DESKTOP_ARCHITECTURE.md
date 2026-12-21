# RemoteX — Tauri 2 Desktop Architecture

**Location:** `apps/desktop/` (`@remotex/desktop` + `apps/desktop/src-tauri/`)  
**Bundle Identifier:** `io.remotex.desktop`

---

## 1. Frontend Structure (`apps/desktop/src/`)
- `app/App.tsx`: Root shell wiring `ErrorBoundary`, `AppProvider`, `Sidebar`, and screen routes.
- `features/`:
  - `welcome/WelcomeScreen.tsx` — Startup overview, detected runtime/OS/display server, honest Phase 1 status.
  - `dashboard/DashboardScreen.tsx` — Combines `DeviceIdCard`, `ConnectionStatusCard`, and `CapabilityMatrix`.
  - `connect/ConnectScreen.tsx` — 9-digit Device ID input & validation; always returns honest `NOT_IMPLEMENTED` (never simulates connections).
  - `settings/SettingsScreen.tsx` — Light default / optional Dark theme toggle, optional read-only `/api/v1/health` check, OS security notes.
  - `about/AboutScreen.tsx` — Build info and platform adapter notes.
- `services/tauriBridge.ts`: Typed wrapper over `@tauri-apps/api/core` `invoke(...)` with an explicit `browser_preview` fallback when running outside Tauri (e.g., plain Vite dev browser or Vitest).
- `components/ErrorBoundary.tsx`: Global React error boundary protecting UI state.

## 2. Security & Least-Privilege Tauri 2 Host (`src-tauri/`)
- **Capabilities (`capabilities/default.json`)**: Grants strictly `core:default` to the `main` window—no shell execution plugins and no unrestricted filesystem scopes.
- **CSP (`tauri.conf.json`)**: Restricts `default-src 'self'` and `connect-src 'self' http://localhost:4000 https://*.supabase.co`.
- **IPC Commands (`src-tauri/src/lib.rs`)**:
  - `get_system_info` → returns OS, arch, display server, and honest `PlatformCapabilities`.
  - `get_preview_device_id` → generates an ephemeral CSPRNG 9-digit preview ID (`isPersistent: false`).
  - `get_connection_status` → reports `remoteConnectionsImplemented: false`.
  - `request_remote_connection` → validates 9-digit `DeviceId` via `remotex-device-identity` and returns `accepted: false, code: "NOT_IMPLEMENTED"`.
- **Zero Secrets**: Desktop bundles contain zero Supabase secret keys and never invoke OS permissions silently.
