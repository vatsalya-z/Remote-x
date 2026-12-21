# PoC #2 — Windows DXGI / WGC + D3D11 + Media Foundation H.264 Pipeline

**Completion State**:
- **Implemented**: Yes ([pocs/poc-02-windows-media/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/Cargo.toml))
- **Compiled (Host Target-Gated)**: Yes (`cargo check --offline` on macOS host)
- **Executed (Windows Stub)**: Host stub executed (`BLOCKED_NON_WINDOWS_HOST`)
- **Benchmarked / Validated on Native Windows Hardware**: **BLOCKED** (no Windows 10/11 hardware or VM available on current macOS Apple M1 host)

---

## 1. Objective

Validate an authentic pure-Rust Windows 10 (1903+) / Windows 11 screen capture, GPU colorspace conversion, and hardware H.264 encoding pipeline using the `windows` crate (`0.58`) without introducing C++ components (`ADR-001`, `ADR-003`):
1. DXGI Desktop Duplication (`IDXGIOutputDuplication`) output enumeration, negative desktop virtual coordinate handling, and `AcquireNextFrame` frame acquisition.
2. Windows Graphics Capture (`Windows.Graphics.Capture` / `GraphicsCaptureSession::IsSupported()`) capability check as hybrid-GPU / Optimus fallback.
3. D3D11 Video Processor (`ID3D11VideoDevice` / `VideoProcessorBlt`) zero-CPU-readback `BGRA -> NV12` conversion.
4. Media Foundation hardware H.264 encoder discovery (`MFTEnumEx` with `MFT_ENUM_FLAG_HARDWARE` + `NV12 -> H264`).
5. Multi-monitor, negative coordinates, DPI/display resolution changes, `DXGI_ERROR_ACCESS_LOST` recovery, and hybrid GPU verification on real Windows hardware.

---

## 2. Environment & Hardware Status

| Dimension | Current Audit State | Target Required for Validation |
|---|---|---|
| **Host OS** | macOS 26.6.2 (Darwin 25.6.0, `arm64`) | Windows 10 (22H2 / 1903+) & Windows 11 x64 |
| **GPU / Driver** | Apple M1 (no WDDM 2.x) | NVIDIA / AMD / Intel Arc or UHD + hybrid Optimus laptop |
| **Native Windows Runtime** | **BLOCKED** | Required on native Windows hardware or GPU-passthrough VM |

---

## 3. Isolated Crate Architecture & Dependencies

- Crate path: [pocs/poc-02-windows-media/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/Cargo.toml) (isolated `[workspace]`, `windows = "0.58"` strictly gated behind `[target.'cfg(windows)'.dependencies]`)
- Modules:
  - [dxgi.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/dxgi.rs): enumerates `IDXGIFactory1` adapters & `IDXGIOutput` desktop coordinates (supporting negative left/top coordinates), creates `ID3D11Device` with `D3D11_CREATE_DEVICE_BGRA_SUPPORT`, opens `IDXGIOutputDuplication`, and samples `AcquireNextFrame` while counting `DXGI_ERROR_WAIT_TIMEOUT` and `DXGI_ERROR_ACCESS_LOST`.
  - [wgc.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/wgc.rs): calls `GraphicsCaptureSession::IsSupported()` to confirm WinRT WGC availability for hybrid-GPU fallback.
  - [d3d11_convert.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/d3d11_convert.rs): creates `ID3D11VideoProcessor` (`D3D11_VIDEO_USAGE_OPTIMAL_SPEED`) and `DXGI_FORMAT_NV12` render-target texture + `VideoProcessorBlt` path.
  - [mf_encode.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/mf_encode.rs): executes `MFStartup` + `MFTEnumEx(MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_ASYNCMFT | MFT_ENUM_FLAG_SORTANDFILTER, NV12 -> H264)` to enumerate real hardware MFTs.

---

## 4. Commands Executed & Observed Outputs (macOS Host)

```zsh
cargo check --offline --manifest-path "pocs/poc-02-windows-media/Cargo.toml"
# Exit code: 0 (Finished dev profile in 8.32s)

cargo run --offline --manifest-path "pocs/poc-02-windows-media/Cargo.toml"
```

Observed output on macOS host:
```json
{
  "status": "BLOCKED_NON_WINDOWS_HOST",
  "host_os": "macos",
  "wgc": {
    "is_supported_os_api": false,
    "notes": "BLOCKED on non-Windows host"
  },
  "displays": [],
  "h264_hw_encoders": [],
  "dxgi_acquired_frames": 0,
  "dxgi_timeouts": 0,
  "dxgi_access_lost": 0,
  "notes": [
    "PoC #2 runtime execution requires real Windows 10/11 hardware or VM with WDDM 2.x GPU driver.",
    "Run `cargo run --release --manifest-path pocs/poc-02-windows-media/Cargo.toml` on Windows."
  ]
}
```

Native `windows-latest` GitHub Actions compilation is additionally wired into [.github/workflows/ci.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/.github/workflows/ci.yml), compiling every `#[cfg(windows)]` module via `cargo check --release`. CI runner compilation confirms API/FFI correctness only and **does not** substitute for real GPU capture/encode testing.

---

## 5. Native Windows Validation Runbook & Evidence Template (For Windows Execution)

Run the following on a physical Windows 10/11 test machine (MSVC toolchain + Windows SDK installed):

```powershell
$env:RUST_BACKTRACE = "1"
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, BuildNumber
Get-CimInstance Win32_VideoController | Select-Object Name, DriverVersion, AdapterRAM
cargo test --release --manifest-path pocs\poc-02-windows-media\Cargo.toml
cargo run --release --manifest-path pocs\poc-02-windows-media\Cargo.toml
```

### Mandatory Verification Scenarios When Unblocked

| Test Case | Expected Behavior to Record | Status |
|---|---|---|
| 1. Primary display DXGI capture (`1080p` / `1440p`) | Non-zero `dxgi_acquired_frames`, zero crashes over 60s & 30-min soak | **BLOCKED** |
| 2. Secondary monitor placed LEFT of primary (`left < 0`) | Negative `left`/`top` coordinates recorded verbatim in `displays[]` | **BLOCKED** |
| 3. Live resolution & DPI scaling change (`100% -> 150%`) | `DXGI_ERROR_ACCESS_LOST` detected cleanly and session re-initialized | **BLOCKED** |
| 4. Hybrid-GPU laptop (`IDXGIOutput1::DuplicateOutput` -> `DXGI_ERROR_UNSUPPORTED`) | Automatic fallback to WGC verified (`wgc.is_supported_os_api == true`) | **BLOCKED** |
| 5. Hardware H.264 encoder discovery (`MFTEnumEx`) | At least one hardware encoder (Intel QSV / NVIDIA NVENC / AMD AMF) listed + Annex-B bitstream validated | **BLOCKED** |

---

## 6. Known Limitations & Risks

1. **DXGI Hybrid-GPU Failure**: On Intel iGPU + NVIDIA dGPU Optimus laptops, if the process runs on the dGPU adapter while the laptop panel is wired to the iGPU, `DuplicateOutput` fails with `DXGI_ERROR_UNSUPPORTED`; WGC (`Windows.Graphics.Capture`) or creating the D3D11 device specifically on the output's owning `IDXGIAdapter1` (already implemented in [dxgi.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/dxgi.rs)) must be benchmarked on real Optimus hardware.
2. **Async MFT Sample Activation**: Full `IMFTransform` async `METransformNeedInput` / `METransformHaveOutput` encoding loop must be measured on Windows hardware for glass-to-glass encode latency and GPU memory behavior under `Alt+Tab` mode switches and UAC Secure Desktop lock.
3. **No Fabricated Claims**: Per project verification rules, zero Windows FPS, latency, CPU, or GPU metrics are claimed until executed on Windows hardware.

---

## 7. Go / No-Go Recommendation

- **Status**: **BLOCKED (Compile Verified via Stub; Native Windows Validation Required)**
- **Recommendation**: **Hold Phase 2 Windows capture/encoder freeze** until the PowerShell runbook above executes on physical Windows 10/11 hardware (and ideally an Optimus hybrid laptop), extending [mf_encode.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-02-windows-media/src/mf_encode.rs) with the async `IMFTransform` encode loop once hardware encoder enumeration confirms driver behavior.
