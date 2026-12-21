# RemoteX — macOS Release & Notarization Guide

- **Tauri Config:** [tauri.conf.json](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/desktop/src-tauri/tauri.conf.json)
- **Entitlements:** [entitlements.plist](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/desktop/src-tauri/entitlements.plist)

## Bundle, Hardened Runtime & Entitlements
- Targets **DMG** & `.app` bundle targeting `minimumSystemVersion: "13.0"` with `hardenedRuntime: true`.
- `com.apple.security.app-sandbox = false` (required for non-sandboxed VideoToolbox Mach XPC IPC and global `CGEventPost` input injection per `ADR-004`).
- Architecture evaluation: Apple Silicon (`aarch64-apple-darwin`) validated locally in PoCs #1/#3/#4 and Keychain HIL; Universal2 (`arm64` + Intel `x86_64`) builds require an Intel test Mac before claiming Intel runtime parity.

## Signing & Notarization Status
- Requires Apple Developer ID Application certificate (`APPLE_CERTIFICATE`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`) + `xcrun notarytool` + `xcrun stapler staple`.
- **Current Notarization Status**: **NOT EXECUTED** (no Developer ID certificate configured locally; notarization & Gatekeeper checks are never claimed without real Apple notary confirmation).
