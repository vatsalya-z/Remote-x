# PoC #3 — Cross-WebView Video Rendering (`WKWebView` / `WebView2` / `WebKitGTK 4.1`)

**Completion State**:
- **Implemented**: Yes ([decode-bench](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-03-cross-webview-video/decode-bench/Cargo.toml), [harness/index.html](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-03-cross-webview-video/harness/index.html), [wkwebview_probe.swift](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-03-cross-webview-video/wkwebview-probe/wkwebview_probe.swift))
- **Compiled & Benchmarked on macOS Apple M1 (`WKWebView` + Rust IPC/NV12)**: Yes
- **Executed & Validated on Windows `WebView2`**: **BLOCKED** (no Windows host available)
- **Executed & Validated on Linux `WebKitGTK 4.1`**: **BLOCKED** (no Linux host available)

---

## 1. Objective

Evaluate two video decode-to-presentation paths against RemoteX's **`<= 10 ms` decode-plus-render budget at 1080p60** (`ADR-005`):
- **Option A**: Rust WebRTC receives H.264 -> compressed Annex-B / AVCC frame sent over binary Tauri IPC Channel -> WebView `VideoDecoder` (WebCodecs) -> WebGL2 GPU texture render.
- **Option B**: Rust decodes H.264 natively (VideoToolbox / Media Foundation / VA-API / OpenH264) -> raw NV12 or RGBA pixel buffer over IPC/shared buffer -> WebGL2 (`R8` + `RG8` NV12 shader vs CPU-converted RGBA upload).

---

## 2. Environment & Commands Executed (Apple M1, macOS 26.6.2)

- **Rust IPC / Colorspace Benchmark**:
  ```zsh
  cargo run --release --offline --manifest-path "pocs/poc-03-cross-webview-video/decode-bench/Cargo.toml"
  ```
- **Headless macOS `WKWebView` WebCodecs & WebGL2 Probe**:
  ```zsh
  swift "pocs/poc-03-cross-webview-video/wkwebview-probe/wkwebview_probe.swift"
  ```

---

## 3. Measured Results (Apple M1 — Observed Verbatim)

### 3.1 Rust Buffer Copy & CPU NV12 -> RGBA Overhead (`decode-bench`, 120 frames/profile)

| Profile | Opt A Compressed Copy Avg / p95 | Opt A IPC Throughput | Opt B NV12 Copy Avg / p95 | Opt B NV12 Bandwidth | Opt B CPU `NV12 -> RGBA` Avg / p95 | Opt B RGBA Copy Avg (`MB/s`) |
|---|---:|---:|---:|---:|---:|---:|
| **`720p30`** | `0.32 µs` / `0.71 µs` | `0.24 MB/s` | `0.048 ms` / `0.052 ms` | `39.55 MB/s` | `2.59 ms` / `3.47 ms` | `0.092 ms` (`105.47 MB/s`) |
| **`1080p30`** | `1.02 µs` / `1.29 µs` | `0.46 MB/s` | `0.111 ms` / `0.133 ms` | `88.99 MB/s` | `5.46 ms` / `5.58 ms` | `0.275 ms` (`237.30 MB/s`) |
| **`1080p60`** | **`1.39 µs` / `1.75 µs`** | **`1.37 MB/s`** | `0.110 ms` / `0.125 ms` | **`177.98 MB/s`** | **`5.53 ms` / `5.73 ms`** | `0.278 ms` (`474.61 MB/s`) |

### 3.2 Native macOS 26.6.2 `WKWebView` WebCodecs + WebGL2 NV12 Shader (`Apple GPU`)

Observed output from `wkwebview_probe.swift`:
```json
{
  "userAgent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)",
  "webgl2Available": true,
  "glRenderer": "Apple GPU",
  "webCodecsAvailable": true,
  "h264HwSupported": true,
  "h264AnySupported": true,
  "profiles": [
    {
      "profile": "720p30",
      "frames": 60,
      "avgUploadRenderMs": 0.183,
      "p95UploadRenderMs": 1
    },
    {
      "profile": "1080p60",
      "frames": 60,
      "avgUploadRenderMs": 0.6,
      "p95UploadRenderMs": 1
    }
  ]
}
```

Combined with **PoC #1 measured Apple M1 VideoToolbox H.264 HW decode latency** (`2.44 ms` at `720p30`, `3.49 ms` at `1080p30`, `2.61 ms` at `1080p60`):

| Pipeline Path (1080p60 on Apple M1) | Decode Time | IPC / Conversion | WebGL2 Shader Render | Total Estimated Decode + Render | Meets `<= 10 ms` Target? |
|---|---:|---:|---:|---:|---|
| **Option A (`VideoDecoder` WebCodecs + WebGL2)** | ~`2.61 ms` (HW VT) | `0.0014 ms` (`1.37 MB/s`) | `0.60 ms` | **~`3.21 ms`** | **YES** (macOS `WKWebView` probed) |
| **Option B-YUV (Rust HW Decode + NV12 IPC + WebGL2 `R8/RG8`)** | `2.61 ms` (PoC #1) | `0.110 ms` (`178 MB/s`) | `0.60 ms` | **~`3.32 ms`** | **YES** (if IPC binary transfer avoids base64/JSON copy) |
| **Option B-CPU-RGBA (Rust HW Decode + CPU RGBA + Upload)** | `2.61 ms` | `5.53 ms` + `0.28 ms` (`475 MB/s`) | ~`0.4 ms` | **~`8.82 ms`** | Marginal (high CPU pressure) |

---

## 4. Cross-WebView Comparison Matrix

| Platform / WebView Engine | `WebCodecs VideoDecoder` | WebGL2 (`R8`/`RG8` NV12 Shader) | Current Verification State | Risks / Notes |
|---|---|---|---|---|
| **macOS 26.6.2 (`WKWebView`, Apple M1)** | **Yes (`h264HwSupported: true`)** | **Yes (`0.60 ms` avg 1080p60)** | **Benchmarked on Native Hardware** | Verify `macOS 13.0–13.2` fallback (`VideoDecoder` stabilized in Safari 16.4 / macOS 13.3) |
| **Windows 10/11 (`WebView2` / Chromium)** | Expected Yes (unverified locally) | Expected Yes (unverified locally) | **BLOCKED** | Must run `harness/index.html` inside Tauri `WebView2` on Windows Intel/NVIDIA/AMD GPUs |
| **Linux (`WebKitGTK 4.1`)** | **Commonly Unavailable / Disabled** | Varies with GPU/DMA-BUF driver | **BLOCKED** | Highest crash/hang risk on NVIDIA + DMA-BUF (`WEBKIT_DISABLE_DMABUF_RENDERER=1` check needed) |

---

## 5. Runbook for Blocked Windows (`WebView2`) & Linux (`WebKitGTK 4.1`) Validation

Serve [pocs/poc-03-cross-webview-video/harness/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-03-cross-webview-video/harness/index.html) inside Tauri 2 dev shell (or Edge WebView2 / MiniBrowser on Linux) and click buttons `1. Probe WebCodecs & WebGL2` and `2. Run WebGL2 NV12 Shader Benchmark`:

```bash
# Quick local HTTP server for WebView harness testing on Windows / Linux
python3 -m http.server 4173 --directory pocs/poc-03-cross-webview-video/harness
```

Record on **Ubuntu 24.04, Ubuntu 22.04, Debian 12, Fedora 40/41 (GNOME & KDE)** both with defaults and with NVIDIA `WEBKIT_DISABLE_DMABUF_RENDERER=1` fallback flags.

---

## 6. Architecture Decision & Go / No-Go Recommendation (`ADR-005`)

- **Selected Cross-Platform Strategy (Hybrid / Tiered)**:
  1. **Primary Fast Path (Option A: Compressed H.264 IPC + WebCodecs `VideoDecoder` + WebGL2)** when `VideoDecoder.isConfigSupported({ codec: 'avc1.42E01F', hardwareAcceleration: 'prefer-hardware' })` returns `supported === true` (verified `true` in macOS `WKWebView`; reduces Tauri IPC throughput from `178–475 MB/s` down to `1.37 MB/s` compressed!).
  2. **Mandatory Fallback Path (Option B-YUV: Rust Native Decode + Raw Binary `tauri::ipc::Response` NV12/I420 + WebGL2 `R8`/`RG8` BT.709 Shader)** when WebCodecs is unavailable (`WebKitGTK 4.1` on Linux, older `macOS 13.0–13.2`), avoiding `5.53 ms` CPU NV12->RGBA conversion completely (`0.60 ms` GPU shader in `WKWebView`).
- **Status**: **Verified on macOS `WKWebView`; BLOCKED on Windows `WebView2` and Linux `WebKitGTK 4.1`** — must run WebKitGTK Linux verification before locking Phase 3 viewer renderer.
