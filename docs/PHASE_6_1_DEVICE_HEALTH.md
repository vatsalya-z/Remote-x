# RemoteX — Phase 6.1: AI Device Health Analysis

**Status:** Local OS metric collection ([`crates/diagnostics`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/crates/diagnostics/src/lib.rs)), backend ingestion & rule-based scoring ([`diagnostics-engine.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/ai/diagnostics-engine.ts)), and desktop UI ([`DiagnosticsScreen.tsx`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/desktop/src/features/diagnostics/DiagnosticsScreen.tsx)) are implemented and tested. Network RTT/loss and capture/encode latency remain explicitly marked `unavailable` until Phase 2 native engines exist; live LLM narrative generation is inactive until a server-side AI provider is configured.

---

## 1. Measurable Local Metrics (`crates/diagnostics`)

Collected via `collect_health_snapshot` (`sysinfo 0.40.5`) off the Tauri main thread (`tauri::async_runtime::spawn_blocking`):
- **CPU:** `cpuUsagePercent` (two-sample average over `MINIMUM_CPU_UPDATE_INTERVAL`), `logicalCpuCount`.
- **Memory:** `memoryTotalBytes`, `memoryAvailableBytes`.
- **System Storage:** `systemVolumeTotalBytes`, `systemVolumeAvailableBytes` (system mount only; paths/mount strings are never serialized).
- **OS Context:** `osName`, `osVersion`, `uptimeSeconds`.
- **Unavailable Metrics (`NOT_YET_MEASURABLE`):** `networkRttMs`, `networkPacketLossPercent`, `captureLatencyMs`, `encodeLatencyMs`, `sessionStability`.

Any unreadable metric returns `null` (`None` in Rust) rather than a fabricated default.

---

## 2. Measurable Scoring Rules (`evaluateDeviceHealth`)

| Domain | Weight | `healthy` (100) | `warning` (60) | `critical` (20) | `unavailable` (excluded) |
|---|---|---|---|---|---|
| `cpu` | 25 | `< 75%` | `75%..90%` | `> 90%` | `cpuUsagePercent` missing |
| `memory` | 25 | `>= 15%` free | `8%..15%` free | `< 8%` free | memory totals missing/invalid |
| `storage` | 20 | `>= 15%` & `>= 5 GiB` free | `< 15%` or `< 5 GiB` free | `< 5%` or `< 2 GiB` free | disk totals missing/invalid |
| `network` | 15 | `rtt <= 100ms` & `loss <= 1%` | `rtt > 100ms` or `loss > 1%` | `rtt > 200ms` or `loss > 3%` | RTT and loss absent |
| `service` | 15 | active & `online`/`busy` | active & `offline` | `isRevoked === true` | `presenceState` unknown |

If fewer than 2 domains have measured values, `overallScore` is `null` and `overallStatus` is `'insufficient_data'`.

---

## 3. Observed Facts vs. AI Explanation Separation

`POST /api/v1/ai/devices/:deviceUuid/health` returns `observedHealth` (measured figures + deterministic rule findings + `knowledgeRef` IDs) separately from `aiStatus` and `aiExplanation`. Storage in [`device_health_snapshots`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/database/migrations/0004_phase6_ai_diagnostics_usage.sql) requires operator review before applying migration `0004`.
