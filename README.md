# RemoteX

RemoteX is an independent commercial cross-platform remote desktop and remote support platform targeting **Windows 10/11**, **macOS (Apple Silicon & Intel where feasible)**, and **Linux (Ubuntu, Debian, Fedora)**.

> **Current Status — Phase 1 (Engineering Foundation Only):**  
> Remote desktop streaming, screen capture, remote mouse/keyboard control, WebRTC P2P transport, and signaling are **not implemented yet**. RemoteX cannot connect to another computer in Phase 1.

---

## Technology Stack

- **Desktop**: Tauri 2, React, TypeScript, Vite, Rust
- **Backend**: NestJS, TypeScript, Supabase PostgreSQL (RLS), Redis (planned)
- **Relay & Media Transport (Planned Phase 2–3)**: WebRTC (ICE/STUN/TURN), Coturn
- **Workspaces**: `pnpm` (TypeScript/Node.js) + `Cargo` (Rust)

## Repository Structure

See [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md) for full details:

- `apps/desktop/` — Tauri 2 + React desktop shell and isolated Rust host
- `apps/api/` — NestJS control plane (`/api/v1`) + Supabase integration
- `apps/dashboard/` — Browser-safe Supabase client module
- `crates/` — OS-independent Rust crates (`common`, `core`, `crypto`, `device-identity`, `capture`, `input`, `session`, `platform`)
- `native/` — Isolated OS adapters (`windows/`, `macos/`, `linux/`)
- `packages/` — Shared TypeScript types & configs (`shared-types`, `config`)
- `database/migrations/` — PostgreSQL initial schema (`0001_initial_schema.sql`)
- `infrastructure/docker/` — Local Redis & Coturn dev compose template
- `docs/` — Phase 0 specifications & Phase 1 engineering guides

## Setup & Development Commands

See [docs/LOCAL_DEVELOPMENT_SETUP.md](docs/LOCAL_DEVELOPMENT_SETUP.md) for OS-specific prerequisites (MSVC/WebView2 on Windows, Xcode CLT on macOS, WebKitGTK 4.1 + PipeWire dev packages on Linux).

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm verify:supabase
pnpm dev:api
pnpm dev:desktop
```

Rust workspace commands (requires `rustup` / `cargo` installed):

```bash
pnpm rust:fmt
pnpm rust:check
pnpm rust:clippy
pnpm rust:test
```
