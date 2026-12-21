# RemoteX — Phase 1 PoC Environment Audit

**Audit Date:** 2026-12-18  
**Methodology:** Ground-truth hardware, OS, SDK, multimedia framework, workspace, and CI inspection prior to writing PoC harnesses. Zero fabricated hardware or benchmark results.

---

## 1. Available Host Hardware & OS

| Property | Observed Value |
| :--- | :--- |
| **Operating System** | macOS `26.6.2` (Build `25G83`, Darwin Kernel `25.6.0`, `RELEASE_ARM64_T8103`) |
| **CPU / SoC** | Apple M1 (`arm64`, 8 physical/logical cores) |
| **System Memory** | 8 GiB unified memory (`8,589,934,592` bytes) |
| **GPU** | Apple M1 integrated GPU & Apple Media Engine (`VideoToolbox` hardware H.264/HEVC) |
| **Virtualization / Other OS Hosts** | None available locally (no Windows 10/11 VM/PC, no Linux VM/PC on current host) |

---

## 2. Installed Toolchains, SDKs & Multimedia Frameworks

| Component | Observed Version / Path | Status |
| :--- | :--- | :--- |
| **Rust Compiler & Cargo** | `rustc 1.100.1` (`2026-11-25`), `cargo 1.100.1` | Installed (`~/.cargo/bin`) |
| **macOS Developer SDK** | `/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk` (SDK `26.5`) | Installed (Command Line Tools; full `Xcode.app` not installed) |
| **Swift / Clang** | Apple Swift `6.3.3` (`swiftlang-6.3.3.1.3 clang-2100.1.1.101`, `arm64-apple-macosx26.0`) | Installed |
| **Apple Multimedia Frameworks** | `ScreenCaptureKit.framework`, `VideoToolbox.framework`, `CoreMedia.framework`, `CoreVideo.framework` | Verified present in `MacOSX.sdk/System/Library/Frameworks/` |
| **Node.js & pnpm** | Node `v24.22.0`, pnpm `11.27.0` | Installed |
| **Docker / Coturn / FFmpeg / pkg-config** | Not found on `PATH` | Missing (`brew` available for local tool installation if needed) |

---

## 3. Existing Repository & Workspace Boundaries

### 3.1 Cargo Workspace (`Cargo.toml`)
- **Workspace Members (`12` total)**:
  - Shared OS-independent crates (`8`): `crates/common`, `crates/core`, `crates/crypto`, `crates/device-identity`, `crates/capture`, `crates/input`, `crates/session`, `crates/platform`
  - Target-isolated native adapter stubs (`3`): `native/windows`, `native/macos`, `native/linux`
  - Desktop Tauri 2 host (`1`): `apps/desktop/src-tauri` (gates native adapters strictly via `[target.'cfg(target_os = "...")'.dependencies]`)
- **Workspace Lint Policy**: `[workspace.lints.rust] unsafe_code = "forbid"`, `[workspace.lints.clippy] all = "warn"`.
- **Current Dependency Versions**: `chrono 0.4`, `rand 0.8`, `serde 1.0`, `serde_json 1.0`, `thiserror 2.0`, `uuid 1.11`, `tauri 2`, `tauri-build 2`.

### 3.2 CI Configuration (`.github/workflows/ci.yml`)
- `js-ts-ci` on `ubuntu-latest` (`pnpm lint`, `format:check`, `typecheck`, `build`, `test`).
- `rust-ci` matrix on `[ubuntu-latest, macos-latest, windows-latest]` (`cargo fmt`, `clippy -D warnings`, `cargo test --workspace`).
- Existing CI covers the Phase 1 monorepo crates, **not** the isolated PoC binaries under `pocs/`.

---

## 4. PoC Feasibility & Testing Limitations Matrix

To maintain strict engineering honesty, each PoC tracks 5 distinct completion states (**Implemented**, **Compiled**, **Executed**, **Benchmarked**, **Validated on native hardware**):

| PoC | Target Scope | What Can Be Validated Locally on Apple M1 | What Is Honest `BLOCKED` (Requires External Native OS/Hardware) |
| :--- | :--- | :--- | :--- |
| **PoC #1: macOS Media** | ScreenCaptureKit + VideoToolbox (`H.264`) | Real compilation, real Apple M1 `VideoToolbox` hardware H.264 encode/decode benchmarks (`720p30`, `1080p30`, `1080p60`), `CGPreflightScreenCaptureAccess` TCC check, and live `SCStream` capture (if TCC granted in interactive session; otherwise honest TCC-denied log). | Intel (`x86_64`) Mac benchmarks and unattended 30-min interactive Screen Recording soak inside non-headless user GUI session. |
| **PoC #2: Windows Media** | DXGI/WGC + D3D11 + Media Foundation | Complete isolated Rust Windows PoC source crate + architecture runbook. | **BLOCKED**: Native compilation & runtime GPU benchmarks (`NVIDIA`/`Intel`/`AMD`/Optimus) require a real Windows 10 (1903+) / Windows 11 x64 machine or VM. |
| **PoC #3: Cross-WebView Video** | `WebView2` vs `WKWebView` vs `WebKitGTK 4.1` | Interactive HTML/WebGL2/WebCodecs benchmark harness + real Apple M1 `VideoToolbox` decode & `openh264` software decode latency measurements (`720p30`/`1080p30`/`1080p60`). | **BLOCKED**: Native `WebView2` (Windows) and `WebKitGTK 4.1` (Ubuntu/Debian/Fedora Intel/AMD/NVIDIA DMA-BUF) execution. |
| **PoC #4: Rust WebRTC** | `webrtc-rs` vs `str0m` + 5 DataChannels + Coturn + `ADR-007` | Full side-by-side Rust compilation, local P2P UDP handshake, synthetic H.264 RTP streaming, all 5 DataChannels, simulated loss/jitter/bandwidth shaping, ICE restart, and Ed25519 SDP fingerprint tampering test. Local `coturn` tested if `brew install coturn` succeeds. | Multi-ISP Symmetric NAT / WAN field tests across separate networks. |
| **PoC #5: Linux Pipeline** | Wayland (`ashpd`/`pipewire`/`libei`/D-Bus) + X11 (`x11rb`) + VA-API/NVENC | Complete isolated Rust Linux PoC source crate + GNOME/KDE test runbook. | **BLOCKED**: Native execution on Ubuntu 24.04/22.04, Debian 12, and Fedora 40/41 (GNOME & KDE Wayland/X11) hosts/VMs. |
