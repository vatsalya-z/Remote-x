# RemoteX — Windows Release & Distribution Guide

- **Tauri Config:** [tauri.conf.json](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/desktop/src-tauri/tauri.conf.json)

## Packaging Configuration
- Targets: **NSIS installer (`.exe`, perMachine mode)** and **MSI**, using `webviewInstallMode: { type: "embedBootstrapper" }` to ensure Microsoft Edge WebView2 Runtime availability on Windows 10/11.
- Version metadata: Semantic version `0.1.0`, bundle identifier `io.remotex.desktop`.

## Signing, SmartScreen & Validation Status
- **Authenticode Certificate Requirements**: Requires an EV Code Signing Certificate (or Azure Trusted Signing) injected into `WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD` secrets in `release.yml`. Fake or self-signed certificates are strictly prohibited.
- **Current Test Status**: **BLOCKED on macOS Host** — fresh install, upgrade migration, uninstall rollback, Windows Defender/SmartScreen reputation, and DPAPI credential persistence have NOT executed yet due to unavailable Windows 10/11 hardware and Authenticode signing certificates.
