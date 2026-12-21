# RemoteX — Local Development Setup Guide

## 1. Common Prerequisites (All Platforms)
- **Node.js**: v22 LTS or newer (verified with Node v24.22.0)
- **pnpm**: v11+ (`corepack enable` or Homebrew `pnpm`)
- **Rust Toolchain**: `rustup` stable with `rustfmt` and `clippy` (matches `rust-toolchain.toml`)
- **Docker (Optional for local Redis/Coturn)**: Docker Desktop / OrbStack / Docker Engine

## 2. OS-Specific System Requirements

### macOS (Apple Silicon & Intel)
```zsh
xcode-select --install
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup component add rustfmt clippy
```

### Windows 10 / 11 (x64)
1. Install **Visual Studio Build Tools 2022** with the **Desktop development with C++** workload (provides MSVC linker and Windows SDK).
2. Confirm **Microsoft Edge WebView2 Evergreen** is installed (preinstalled on Windows 11).
3. Install **Rust (`x86_64-pc-windows-msvc`)** via `rustup-init.exe`.
4. Install **Node.js 22 LTS** and **pnpm**.

### Linux (Ubuntu 24.04/22.04, Debian 12/13, Fedora 40/41+)
**Ubuntu / Debian:**
```bash
sudo apt-get update && sudo apt-get install -y \
  build-essential curl wget file pkg-config \
  libwebkit2gtk-4.1-dev libssl-dev libxdo-dev \
  libayatana-appindicator3-dev librsvg2-dev \
  libpipewire-0.3-dev libxkbcommon-dev
```
**Fedora:**
```bash
sudo dnf install -y \
  gcc gcc-c++ make curl wget file pkgconf-pkg-config \
  webkit2gtk4.1-devel openssl-devel libxdo-devel \
  libappindicator-gtk3-devel librsvg2-devel \
  pipewire-devel libxkbcommon-devel
```
Then install Rust via `rustup`.

## 3. Environment Setup (Secrets Never Committed)
1. Copy `apps/api/.env.example` → `apps/api/.env` and set your **rotated** Supabase credentials.
2. Copy `apps/dashboard/.env.example` → `apps/dashboard/.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` only.
3. Never place `SUPABASE_SECRET_KEY` inside `apps/desktop` or `apps/dashboard`.

## 4. Common Development Commands
```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm verify:supabase
pnpm dev:api
pnpm dev:desktop
pnpm --filter @remotex/desktop tauri:dev
```
