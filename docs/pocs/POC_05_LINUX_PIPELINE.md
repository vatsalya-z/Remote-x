# PoC #5 — Linux Wayland (XDG Portal / PipeWire / `libei`) & X11 Pipeline

**Completion State**:
- **Implemented**: Yes ([pocs/poc-05-linux-media/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/Cargo.toml))
- **Compiled / Checked (Host Target-Gated)**: Yes (`cargo check` locked `ashpd 0.9.3`, `pipewire 0.8.0`, `reis 0.3.0`, `x11rb 0.13.2` cleanly on macOS host)
- **Executed (Host Stub)**: Host stub executed (`BLOCKED_NON_LINUX_HOST`)
- **Benchmarked / Validated on Native Linux Hardware (GNOME & KDE, Wayland & X11)**: **BLOCKED** (no Linux VM or physical machine available on current macOS Apple M1 host)

---

## 1. Objective

Validate separated, permission-respecting Linux Wayland and X11 media/input backends and hardware/fallback H.264 encoders (`ADR-017`, `docs/LINUX_NATIVE_SPEC.md`):
- **Wayland**: `ashpd` (XDG Desktop Portal `ScreenCast`, `RemoteDesktop`, `Clipboard`), `pipewire` (`pipewire-rs` DMA-BUF vs MemFd buffer types), `reis` (`libei` EIS socket vs D-Bus portal input fallback).
- **X11**: `x11rb` (`MIT-SHM`, `XDamage`, `XTest`, `XRandR`).
- **Codecs**: VA-API (`vainfo`), NVIDIA NVENC (`/dev/nvidia0` / `nvidia-smi`), and BSD-licensed Cisco OpenH264 software fallback policy.
- Separate GNOME (Mutter) and KDE Plasma 6 (KWin) behavioral evaluation across Ubuntu 24.04 / 22.04, Debian 12, and Fedora 40/41.

---

## 2. Environment & Target Distribution Matrix

| Distro / Desktop | Session | Capture / Input Scope | Host Test Status |
|---|---|---|---|
| **Ubuntu 24.04 LTS (GNOME 46)** | Wayland + X11 | Primary Ubuntu target; `xdg-desktop-portal-gnome`, PipeWire, `libei` (`reis`) check | **BLOCKED** (no Linux host) |
| **Ubuntu 22.04 LTS (GNOME 42)** | Wayland + X11 | Older portal ABI; verify `ScreenCast` / `RemoteDesktop` D-Bus input fallback when `libei` absent | **BLOCKED** (no Linux host) |
| **Fedora 40/41 (GNOME & KDE Plasma 6)** | Wayland | Validate PipeWire DMA-BUF, fractional scaling coordinates, `ConnectToEIS` in KWin vs Mutter | **BLOCKED** (no Linux host) |
| **Debian 12 (Bookworm)** | Wayland / X11 | Verify baseline PipeWire / `libportal` & X11 fallback parity | **BLOCKED** (no Linux host) |

---

## 3. Isolated Crate Architecture & Dependencies

- Crate path: [pocs/poc-05-linux-media/](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/Cargo.toml) (isolated `[workspace]`; all Linux dependencies gated behind `[target.'cfg(target_os = "linux")'.dependencies]`, ensuring zero Windows/macOS build pollution)
- Strictly separated modules:
  - [wayland.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/src/wayland.rs): probes `XDG_SESSION_TYPE`, `XDG_CURRENT_DESKTOP`, `$XDG_RUNTIME_DIR/pipewire-0`, and XDG Desktop Portal D-Bus interfaces (`Screencast`, `RemoteDesktop`, `Clipboard`), explicitly distinguishing GNOME Mutter vs KDE KWin fractional scaling / `libei` behavior.
  - [x11.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/src/x11.rs): pure-Rust `x11rb` probe verifying `MIT-SHM`, `XDamage`, `XTest`, and `XRandR` multi-monitor geometries (`x`, `y`, `width`, `height`, `primary`).
  - [codecs.rs](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/pocs/poc-05-linux-media/src/codecs.rs): inspects `/dev/dri/*` render nodes, `vainfo` (`VAProfileH264` + `VAEntrypointEncSlice`), NVIDIA device nodes / `nvidia-smi`, and documents Cisco OpenH264 BSD-2-Clause fallback licensing constraint.

---

## 4. Commands Executed & Observed Outputs (macOS Host)

```zsh
cargo check --manifest-path "pocs/poc-05-linux-media/Cargo.toml"
# Locked 213 packages (ashpd 0.9.3, pipewire 0.8.0, reis 0.3.0, x11rb 0.13.2)
# Exit code: 0 (Finished dev profile in 9.76s)

cargo run --offline --manifest-path "pocs/poc-05-linux-media/Cargo.toml"
```

Observed host output:
```json
{
  "status": "BLOCKED_NON_LINUX_HOST",
  "host_os": "macos",
  "wayland": {
    "session_type": "non-linux",
    "desktop_env": "n/a",
    "screencast_portal_checked": false,
    "remote_desktop_portal_checked": false,
    "clipboard_portal_checked": false,
    "libei_supported": false,
    "pipewire_socket_present": false,
    "notes": [
      "BLOCKED: Linux Wayland/Portal runtime not available on host OS."
    ]
  },
  "x11": {
    "connected": false,
    "mit_shm_available": false,
    "xdamage_available": false,
    "xtest_available": false,
    "xrandr_available": false,
    "monitors": [],
    "notes": [
      "BLOCKED: X11 runtime not available on host OS."
    ]
  },
  "codecs": {
    "vainfo_found": false,
    "vaapi_h264_encode_reported": false,
    "nvidia_gpu_found": false,
    "dri_render_nodes": [],
    "openh264_bsd_fallback_policy": "BLOCKED on non-Linux host"
  }
}
```

Native `ubuntu-latest` CI compilation (`libpipewire-0.3-dev` + `libclang-dev` + `cargo check --release`) is added in [.github/workflows/ci.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/.github/workflows/ci.yml). Headless CI confirms PipeWire C-header/Rust compilation only and does **not** test interactive desktop portal consent, compositor fractional scaling, or hardware encoders.

---

## 5. Native Linux Validation Runbook (GNOME, KDE, Wayland, X11)

Execute inside interactive desktop sessions (never bypass portal consent; record GNOME and KDE separately):

```bash
# Prerequisites (Ubuntu/Debian)
sudo apt update && sudo apt install -y libpipewire-0.3-dev libclang-dev pkg-config vainfo

# Prerequisites (Fedora)
sudo dnf install -y pipewire-devel clang-devel pkgconf-pkg-config libva-utils

# Record exact distro & compositor versions
cat /etc/os-release
echo "Session=$XDG_SESSION_TYPE Desktop=$XDG_CURRENT_DESKTOP"
vainfo | grep -E "VAProfileH264|VAEntrypoint" || true
nvidia-smi --query-gpu=name,driver_version --format=csv,noheader || true

# Run PoC #5 probe
cargo run --release --manifest-path pocs/poc-05-linux-media/Cargo.toml
```

### Required Native Verification Checklist When Unblocked

| Scenario | Validation Required | GNOME Status | KDE Plasma 6 Status |
|---|---|---|---|
| **Wayland Portal ScreenCast + Revocation** | Prompt user consent, verify `PipeWire` stream start, revoke from desktop indicator, verify immediate stream tear-down | **BLOCKED** | **BLOCKED** |
| **DMA-BUF vs MemFd Negotiation** | Test Intel/AMD & NVIDIA Wayland DMA-BUF buffer import vs `MemFd` CPU fallback | **BLOCKED** | **BLOCKED** |
| **`libei` (`reis`) vs D-Bus Input** | Verify `ConnectToEIS` where portal supports it (Ubuntu 24.04 / Fedora 40+), D-Bus fallback on Ubuntu 22.04 / Debian 12 | **BLOCKED** | **BLOCKED** |
| **Fractional Scaling & Multi-Monitor Hotplug** | `125%` / `150%` scale normalized `[0.0, 1.0]` pointer mapping + monitor unplug/replug | **BLOCKED** | **BLOCKED** |
| **Clipboard Portal Availability** | Verify portal `Clipboard` session behavior when backgrounded | **BLOCKED** | **BLOCKED** |
| **X11 Session (`MIT-SHM`/`XDamage`/`XTest`/`XRandR`)** | Measure X11 capture & normalized `XRandR` multi-monitor input | **BLOCKED** | **BLOCKED** |

---

## 6. Known Architectural Constraints & Risks

1. **Wayland ≠ X11**: RemoteX must keep Wayland (`ashpd` + `pipewire` + `reis`) and X11 (`x11rb`) in strictly isolated modules dispatched by session capability, never assuming silent input, silent capture, or identical coordinate spaces.
2. **Fractional Scaling Divergence**: GNOME Mutter and KDE Plasma 6 handle logical vs physical compositor dimensions differently across `xdg-desktop-portal` versions; coordinate normalization must be calibrated per compositor stream metadata on live Linux hardware.
3. **NVIDIA + PipeWire + WebKitGTK**: NVIDIA proprietary drivers on Wayland frequently hit DMA-BUF modifier negotiation failures requiring graceful `MemFd` fallback and explicit WebView rendering validation (`PoC #3`).

---

## 7. Go / No-Go Recommendation

- **Status**: **BLOCKED (Target-Gated Dependency Resolution Verified; Native Linux Runtime Validation Required)**
- **Recommendation**: **Hold Phase 2 Linux capture/input implementation lock** until interactive Wayland+X11 test runs complete on Ubuntu 24.04 (GNOME), Ubuntu 22.04 (D-Bus fallback check), Fedora 40/41 (GNOME + KDE Plasma 6), and Debian 12, alongside PoC #3's `WebKitGTK 4.1` rendering verification.
