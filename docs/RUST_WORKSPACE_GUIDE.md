# RemoteX — Rust Workspace Guide

**Workspace Manifest:** [Cargo.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/Cargo.toml)  
**Toolchain Pin:** [rust-toolchain.toml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/rust-toolchain.toml) (`stable`, `rustfmt`, `clippy`)

---

## 1. Safety & Dependency Rules
- **`unsafe_code = "forbid"`**: Enforced across all workspace members via `[workspace.lints.rust]`. Future Phase 2 FFI bindings inside `native/{windows,macos,linux}` will isolate any required `unsafe` blocks strictly behind safe Rust wrappers.
- **Centralized Dependencies**: Shared crates (`serde`, `serde_json`, `thiserror`, `rand`, `uuid`, `chrono`, `tracing`) are declared once in `[workspace.dependencies]`.
- **Target Isolation**: `apps/desktop/src-tauri/Cargo.toml` pulls `remotex-native-windows`, `remotex-native-macos`, or `remotex-native-linux` exclusively via `[target.'cfg(target_os = "...")'.dependencies]`.

## 2. Workspace Crates

| Crate | Package Name | Phase 1 Responsibility |
| :--- | :--- | :--- |
| `crates/common` | `remotex-common` | `OsKind`, `CpuArch`, `DisplayServerKind`, `BuildMetadata` |
| `crates/core` | `remotex-core` | `CoreError`, `CoreResult`, `AppLifecycle`, `CoreLifecycleManager` |
| `crates/crypto` | `remotex-crypto` | `SecureRandom` (`OsSecureRandom` using `OsRng`), `KeyLifecycle`, `StubKeyStore` |
| `crates/device-identity` | `remotex-device-identity` | 9-digit `DeviceId` validation, `EphemeralPreviewIdentityProvider` |
| `crates/capture` | `remotex-capture` | `DisplayDescriptor`, `CaptureConfig`, `ScreenCapturer`, `StubScreenCapturer` |
| `crates/input` | `remotex-input` | `InputPermissionStatus`, `NormalizedPointerEvent`, `KeyboardEvent`, `InputController` |
| `crates/session` | `remotex-session` | `SessionStateMachine`, `SessionRole`, `SessionPermissions`, `SessionMetadata` |
| `crates/platform` | `remotex-platform` | `PlatformAdapter`, `PlatformCapabilities`, `CapabilityState`, OS/Arch detection |
| `native/windows` | `remotex-native-windows` | Isolated Windows adapter boundary (Phase 1 honest `NotImplemented` capabilities) |
| `native/macos` | `remotex-native-macos` | Isolated macOS adapter boundary (TCC permissions + Swift/ObjC boundary documented) |
| `native/linux` | `remotex-native-linux` | Isolated Linux adapter boundary (`Wayland` vs `X11` runtime detection, `libei`/Portal/PipeWire docs) |

## 3. Rust Verification Commands
```bash
cargo fmt --all -- --check
cargo check --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```
