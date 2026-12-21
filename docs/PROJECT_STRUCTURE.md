# RemoteX — Project Structure

**Phase:** Phase 1 (Monorepo & Engineering Foundation)

```text
REMOTEX/
├── apps/
│   ├── api/                             # NestJS modular monolith (/api/v1) + Supabase SDK
│   │   ├── src/
│   │   │   ├── common/                  # Secret-redacting logger, RFC 9457 exception filter
│   │   │   ├── config/                  # Startup environment validation
│   │   │   ├── modules/
│   │   │   │   ├── boundaries/          # Reserved Phase 2+ domain module boundaries
│   │   │   │   ├── health/              # GET /api/v1/health
│   │   │   │   └── supabase/            # SupabaseService (admin/public/user-scoped)
│   │   │   ├── scripts/                 # verify-supabase.ts live connectivity probe
│   │   │   └── __tests__/               # Unit & integration tests (Vitest)
│   │   └── .env.example                 # Placeholder config (actual .env gitignored)
│   ├── dashboard/                       # Browser-safe Supabase client & future Next.js portal
│   │   ├── src/
│   │   │   ├── lib/supabase.ts          # Publishable-key browser client (rejects secrets)
│   │   │   └── __tests__/               # Browser client safety tests
│   │   └── .env.example
│   └── desktop/                         # Tauri 2 + React + TypeScript + Vite desktop app
│       ├── src/
│       │   ├── app/                     # App root shell
│       │   ├── components/              # ErrorBoundary, Sidebar, DeviceIdCard, CapabilityMatrix
│       │   ├── features/                # welcome, dashboard, connect, settings, about screens
│       │   ├── hooks/                   # useTheme
│       │   ├── services/                # tauriBridge.ts (typed Tauri IPC + browser fallback)
│       │   ├── stores/                  # AppProvider state context
│       │   ├── styles/                  # Light default + Dark theme CSS tokens
│       │   ├── types/                   # Desktop TS types
│       │   └── __tests__/               # React component & boundary tests
│       ├── src-tauri/                   # Tauri 2 Rust host (least-privilege capabilities)
│       └── .env.example                 # VITE_API_BASE_URL only (zero Supabase secrets)
├── crates/                              # OS-independent shared Rust core workspace
│   ├── common/                          # OS/Arch/DisplayServer enums & build metadata
│   ├── core/                            # CoreError, CoreResult, AppLifecycle
│   ├── crypto/                          # SecureRandom (OsRng) & KeyLifecycle traits
│   ├── device-identity/                 # 9-digit DeviceId validation & CSPRNG preview ID
│   ├── capture/                         # ScreenCapturer trait & DisplayDescriptor
│   ├── input/                           # InputController trait & normalized events
│   ├── session/                         # SessionStateMachine & SessionPermissions
│   └── platform/                        # PlatformAdapter trait & CapabilityStatus model
├── native/                              # Target-isolated OS native adapter stubs
│   ├── windows/                         # DXGI/WGC + SendInput/UIPI integration boundary
│   ├── macos/                           # ScreenCaptureKit + TCC + Swift/ObjC boundary
│   └── linux/                           # Wayland (PipeWire/Portal/libei) & X11 (x11rb) boundary
├── packages/
│   ├── config/                          # Shared tsconfig.base.json
│   └── shared-types/                    # Shared TS DTOs across desktop, api, and web
├── database/
│   └── migrations/                      # 0001_initial_schema.sql (18 tables + RLS)
├── infrastructure/
│   └── docker/                          # Local Redis 7 + Coturn dev compose template
├── docs/                                # Phase 0 architecture + Phase 1 engineering docs
├── .github/workflows/ci.yml             # Cross-platform JS/TS & Rust CI workflow
├── Cargo.toml                           # Root Cargo workspace (unsafe_code = "forbid")
├── rust-toolchain.toml                  # Stable channel + rustfmt + clippy
├── pnpm-workspace.yaml                  # pnpm apps/* and packages/* workspace
└── package.json                         # Root workspace scripts
```
