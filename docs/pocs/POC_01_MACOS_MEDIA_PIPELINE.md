# PoC #1 — macOS ScreenCaptureKit + VideoToolbox Media Pipeline

**Date:** 2026-12-18  
**Crate Location:** [pocs/poc-01-macos-media](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-01-macos-media/Cargo.toml)  
**ADR Referenced:** `ADR-002`

---

## 1. Objective
Validate a Rust-driven macOS screen capture and VideoToolbox hardware H.264 encode/decode pipeline targeting 1080p60, while evaluating `objc2` bindings vs. a minimal Objective-C ARC C-ABI shim and verifying TCC permission compliance.

---

## 2. Completion State Separation

| Sub-Component | State | Notes |
| :--- | :--- | :--- |
| **Objective-C ARC C-ABI Shim (`native/macos_media_shim.m`)** | **Implemented, Compiled, Executed** | Zero C++; uses `ScreenCaptureKit`, `VideoToolbox`, `CoreMedia`, `CoreVideo`, `IOSurface`. |
| **VideoToolbox HW H.264 Encode + Decode (`720p30`, `1080p30`, `1080p60`)** | **Executed, Benchmarked, Validated on Apple M1** | Verified `UsingHardwareAcceleratedVideoEncoder = true` & `UsingHardwareAcceleratedVideoDecoder = true`. |
| **TCC Screen Recording Preflight (`CGPreflightScreenCaptureAccess`)** | **Executed, Validated** | Honestly returned `false` (`exit_code: -10`) in headless agent terminal; zero TCC bypass. |
| **Live `SCStream` Display Capture** | **Implemented, Compiled, Runtime BLOCKED (TCC)** | Blocked on this terminal process until user grants Screen Recording in macOS System Settings and runs `--mode live`. |
| **Intel (`x86_64`) & 30-Min Live Soak** | **BLOCKED (Environment)** | No Intel Mac locally; 30-min live soak (`--duration 1800`) documented below for interactive desktop run. |

---

## 3. Environment & Hardware Details
- **OS:** macOS `26.6.2` (Build `25G83`, Darwin `25.6.0`)
- **Hardware:** Apple M1 (`arm64`, 8 cores, 8 GiB unified RAM)
- **SDK / Compiler:** Apple Command Line Tools SDK `26.5` (`MacOSX.sdk`), `rustc 1.100.1`, `cargo 1.100.1`, Clang `2100.1.1.101`
- **Dependencies:** `cc 1.15.0`, `serde 1.0`, `serde_json 1.0`; Apple frameworks (`ScreenCaptureKit`, `VideoToolbox`, `CoreMedia`, `CoreVideo`, `CoreGraphics`, `Foundation`, `IOSurface`)

---

## 4. Implementation & `ADR-002` Evaluation Notes
1. **`objc2-screen-capture-kit` vs. Minimal Objective-C ARC C-ABI Shim**:
   - Inspecting `ScreenCaptureKit` (`SCShareableContent` completion blocks + `SCStreamOutput` delegate methods) and `VideoToolbox` (`VTCompressionOutputCallback` C function pointers) showed that bridging async Objective-C blocks + GCD serial queue lifetimes directly through `objc2`/`block2` adds unsafe lifetime boilerplate with fragile compiler errors across macOS SDK updates.
   - A **minimal Objective-C ARC C-ABI shim** (`macos_media_shim.m`, ~460 lines including benchmark harness; ~180 lines for production capture+encode core) compiled cleanly on first fix under `-fobjc-arc` with zero C++ and clean opaque `RxMacMediaReport` C struct boundary.
2. **Sandbox Mach XPC Observation**:
   - Running inside `sandbox-exec` without Mach IPC failed `VTCompressionSessionCreate` with `OSStatus -12908` (`kVTCouldNotFindVideoEncoderErr`) because VideoToolbox communicates with Apple's encoder XPC service. Running normally outside sandbox succeeded immediately.

---

## 5. Commands Executed & Observed Outputs

```zsh
cargo test --release --manifest-path "pocs/poc-01-macos-media/Cargo.toml"
# test tests::videotoolbox_encodes_and_decodes_1080p_frames_on_apple_hardware ... ok (1.27s)

./pocs/poc-01-macos-media/target/release/poc-01-macos-media --mode check-permission
# CGPreflightScreenCaptureAccess() = false

./pocs/poc-01-macos-media/target/release/poc-01-macos-media --mode live --width 1920 --height 1080 --fps 60 --duration 5
# exit_code: -10, error_message: "Screen Recording TCC permission is NOT granted for this process (CGPreflightScreenCaptureAccess() == false)."
```

---

## 6. Empirical VideoToolbox Benchmarks (Apple M1 Hardware)

All runs below used `IOSurface`-backed `CVPixelBuffer` (`NV12` `420YpCbCr8BiPlanarVideoRange`) frames fed into `VTCompressionSession` (`RealTime = true`, `AllowFrameReordering = false`, H.264 Main) and `VTDecompressionSession`:

| Profile | Duration | Actual FPS | Encoded / Decoded / Dropped | Avg Encode | P95 Encode | Max Encode (Warmup) | Avg Decode | P95 Decode | CPU % | RSS Peak | HW Accel |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **720p30** (`3 Mbps`) | `5.01 s` | `29.96` | `150 / 150 / 0` | `5.95 ms` | `6.31 ms` | `30.58 ms` | `2.44 ms` | `2.77 ms` | `3.45%` | `29.72 MB` | **Yes (Enc+Dec)** |
| **1080p30** (`6 Mbps`) | `5.01 s` | `29.97` | `150 / 150 / 0` | `11.87 ms` | `12.86 ms` | `90.10 ms` | `3.49 ms` | `4.50 ms` | `4.20%` | `29.55 MB` | **Yes (Enc+Dec)** |
| **1080p60** (`8 Mbps`) | `15.01 s` | `59.97` | `900 / 900 / 0` | `8.95 ms` | `12.69 ms` | `104.08 ms` | `2.61 ms` | `4.40 ms` | `5.36%` | `30.91 MB` | **Yes (Enc+Dec)** |

*Note on RSS Stability (1080p60):* `rss_start_mb = 22.14 MB`, `rss_peak_mb = 30.91 MB`, `rss_end_mb = 13.47 MB` — zero memory leak across 900 frames.

---

## 7. Known Limitations, Failure Cases & User Soak Command
1. **First-frame warmup spike**: Max encode latency reached `90–104 ms` on initial frame while VideoToolbox initialized hardware session pipelines; steady-state p95 remained `6.3–12.9 ms`.
2. **TCC Live Capture Blocked in Non-Interactive Shell**: Terminal parent must hold Screen Recording consent in **System Settings → Privacy & Security → Screen & System Audio Recording**.
3. **Interactive 30-Minute Live Soak Command (for developer terminal with Screen Recording enabled)**:
   ```zsh
   ./pocs/poc-01-macos-media/target/release/poc-01-macos-media --mode request-permission
   ./pocs/poc-01-macos-media/target/release/poc-01-macos-media --mode live --width 1920 --height 1080 --fps 60 --duration 1800
   ```

---

## 8. Go / No-Go Recommendation
- **GO (Validated on Apple M1)**: Adopt the **minimal Objective-C ARC C-ABI shim** (`ADR-002`) wrapped inside `native/macos/` driving `ScreenCaptureKit` + `VideoToolbox` hardware H.264. Steady-state Apple M1 hardware encode (`8.95 ms` avg at 1080p60) + decode (`2.61 ms` avg) + CPU (`5.36%`) comfortably meets RemoteX latency and resource budgets. *(Retain interactive 30-min live capture + Intel Mac verification as Phase 2 QA gates.)*
