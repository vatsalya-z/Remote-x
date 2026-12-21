# RemoteX — Cross-Platform Build Guide

**Target Platforms:** Windows 10/11 (`x86_64-pc-windows-msvc`) | macOS 13+ (`aarch64-apple-darwin` & `x86_64-apple-darwin`) | Linux (`x86_64-unknown-linux-gnu`)

---

## 1. Native Build Policy
Cross-platform desktop binaries (`.exe`/`.msi`, `.app`/`.dmg`, `.deb`/`.rpm`/AppImage) **must be built on native OS runners** (via `.github/workflows/ci.yml` or dedicated OS hosts), because Tauri 2 links directly against WebView2 (Windows), WKWebView/AppKit (macOS), and WebKitGTK 4.1 (Linux). Never claim a platform build passes unless executed on that compatible OS environment.

## 2. Build Commands Per Target

### TypeScript & Frontend Assets (Any OS)
```bash
pnpm --filter @remotex/shared-types build
pnpm --filter @remotex/api build
pnpm --filter @remotex/dashboard build
pnpm --filter @remotex/desktop build
```

### Windows Build (Windows 10/11 Runner)
```powershell
pnpm install
pnpm --filter @remotex/shared-types build
pnpm --filter @remotex/desktop tauri:build
```

### macOS Build (macOS Runner)
```zsh
pnpm install
pnpm --filter @remotex/shared-types build
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm --filter @remotex/desktop tauri:build -- --target universal-apple-darwin
```

### Linux Build (Ubuntu / Debian / Fedora Runner)
```bash
pnpm install
pnpm --filter @remotex/shared-types build
pnpm --filter @remotex/desktop tauri:build
```
*(In Phase 1, `crates/remotex-native-*` crates compile cleanly without invoking OS-specific capture APIs; Phase 2 introduces target-gated native system libraries per OS.)*
