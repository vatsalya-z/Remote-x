# RemoteX — Cross-Platform Release QA Report

**Date:** 2026-12-18  
**Host Verification Machine:** macOS `26.6.2` (`arm64`, Apple M1)

## Cross-Platform Packaging & Runtime Matrix

| Platform | Target Format | Build Config Status | Signing / Notarization | Live Install / Uninstall & 3x3 Session QA |
|---|---|---|---|---|
| **Windows 10/11 (`x86_64`)** | NSIS `.exe` + MSI (WebView2 bootstrapper) | Configured in `tauri.conf.json` + `release.yml` (`windows-latest`) | **BLOCKED (No EV Authenticode cert)** | **BLOCKED (No Windows 10/11 hardware)** |
| **macOS 13+ (`arm64` / Intel)** | DMG + `.app` (`Hardened Runtime`, non-sandboxed) | Configured in `tauri.conf.json` + `entitlements.plist` + `release.yml`; Rust core + Keychain tested locally | **BLOCKED (No Apple Developer ID cert / notarization run)** | **PARTIAL** (Apple Keychain + PoC #1 VideoToolbox + WKWebView tested; DMG install/Gatekeeper/live session QA **BLOCKED**) |
| **Linux (Ubuntu/Debian/Fedora)** | `.deb`, `.rpm`, `.AppImage` | Configured in `tauri.conf.json` + `release.yml` (`ubuntu-latest`) | **BLOCKED (No GPG signing key)** | **BLOCKED (No Linux GNOME/KDE hardware)** |

Per release rules, **no cross-platform runtime pass, Windows Defender/SmartScreen pass, Apple notarization, or 9-way session QA is claimed**.
