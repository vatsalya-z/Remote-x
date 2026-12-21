//! RemoteX local device health metric collection (Phase 6.1).
//!
//! Collects only the minimum, non-content system metrics needed for health analysis:
//! CPU utilisation, memory totals, the system volume's capacity, OS version and uptime.
//!
//! Privacy rules enforced here:
//! - No process names, command lines, user names, host names, file paths or mount points.
//! - No screen, keyboard, clipboard or file content.
//! - A metric that cannot be measured is reported as `None`, never as an invented value.

use serde::Serialize;
use sysinfo::{CpuRefreshKind, Disks, MemoryRefreshKind, RefreshKind, System};

/// Schema version of [`HealthSnapshot`]; the backend rejects unknown versions.
pub const SNAPSHOT_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HealthSnapshot {
    pub schema_version: u32,
    /// Unix seconds at which the snapshot was taken on the device.
    pub collected_at_unix: u64,
    /// Global CPU utilisation in percent (0–100), averaged over the sampling interval.
    pub cpu_usage_percent: Option<f32>,
    pub logical_cpu_count: Option<u32>,
    pub memory_total_bytes: Option<u64>,
    pub memory_available_bytes: Option<u64>,
    /// Capacity of the volume hosting the operating system.
    pub system_volume_total_bytes: Option<u64>,
    pub system_volume_available_bytes: Option<u64>,
    pub os_name: Option<String>,
    pub os_version: Option<String>,
    pub uptime_seconds: Option<u64>,
    /// Metrics this build cannot measure yet (reported honestly, never fabricated).
    pub unavailable_metrics: Vec<&'static str>,
}

/// Metrics that require subsystems not implemented yet (Phase 2 transport/media engines).
pub const NOT_YET_MEASURABLE: &[&str] = &[
    "networkRttMs",
    "networkPacketLossPercent",
    "captureLatencyMs",
    "encodeLatencyMs",
    "sessionStability",
];

/// Collects a snapshot. Blocks for roughly `sysinfo::MINIMUM_CPU_UPDATE_INTERVAL`
/// (~200 ms) when CPU sampling is available because utilisation needs two samples.
pub fn collect_health_snapshot(collected_at_unix: u64) -> HealthSnapshot {
    let sys_result = System::new_with_specifics(
        RefreshKind::nothing()
            .with_cpu(CpuRefreshKind::nothing().with_usage())
            .with_memory(MemoryRefreshKind::nothing().with_ram()),
    );

    let (cpu_usage, logical_cpu_count, memory_total, memory_available) = match sys_result {
        Ok(mut sys) => {
            std::thread::sleep(sysinfo::MINIMUM_CPU_UPDATE_INTERVAL);
            sys.refresh_cpu_usage();
            let cpu_count = sys.cpus().len();
            let usage = if cpu_count > 0 {
                sanitize_percent(sys.global_cpu_usage())
            } else {
                None
            };
            let mem_total = non_zero(sys.total_memory());
            let mem_avail = mem_total.map(|_| sys.available_memory());
            (
                usage,
                u32::try_from(cpu_count).ok().filter(|c| *c > 0),
                mem_total,
                mem_avail,
            )
        }
        Err(_) => (None, None, None, None),
    };

    let volumes: Vec<VolumeSample> = match Disks::new_with_refreshed_list() {
        Ok(disks) => disks
            .iter()
            .map(|d| VolumeSample {
                is_system: is_system_mount(&d.mount_point().to_string_lossy()),
                total: d.total_space(),
                available: d.available_space(),
            })
            .collect(),
        Err(_) => Vec::new(),
    };
    let system_volume = select_system_volume(&volumes);

    let mut unavailable: Vec<&'static str> = NOT_YET_MEASURABLE.to_vec();
    if cpu_usage.is_none() {
        unavailable.push("cpuUsagePercent");
    }
    if memory_total.is_none() {
        unavailable.push("memory");
    }
    if system_volume.is_none() {
        unavailable.push("systemVolume");
    }

    HealthSnapshot {
        schema_version: SNAPSHOT_SCHEMA_VERSION,
        collected_at_unix,
        cpu_usage_percent: cpu_usage,
        logical_cpu_count,
        memory_total_bytes: memory_total,
        memory_available_bytes: memory_available,
        system_volume_total_bytes: system_volume.map(|v| v.total),
        system_volume_available_bytes: system_volume.map(|v| v.available),
        os_name: System::name().ok(),
        os_version: System::os_version().ok(),
        uptime_seconds: System::uptime().ok().and_then(non_zero),
        unavailable_metrics: unavailable,
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct VolumeSample {
    is_system: bool,
    total: u64,
    available: u64,
}

fn is_system_mount(mount: &str) -> bool {
    if cfg!(target_os = "windows") {
        let drive = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".to_string());
        mount
            .to_ascii_uppercase()
            .starts_with(&drive.to_ascii_uppercase())
    } else {
        mount == "/"
    }
}

/// Prefer the OS volume; otherwise the largest volume. Volumes reporting zero capacity are ignored.
fn select_system_volume(volumes: &[VolumeSample]) -> Option<VolumeSample> {
    let valid = volumes
        .iter()
        .filter(|v| v.total > 0 && v.available <= v.total);
    let mut largest: Option<VolumeSample> = None;
    for v in valid {
        if v.is_system {
            return Some(*v);
        }
        if largest.is_none_or(|l| v.total > l.total) {
            largest = Some(*v);
        }
    }
    largest
}

fn sanitize_percent(value: f32) -> Option<f32> {
    if value.is_finite() && (0.0..=100.0).contains(&value) {
        Some((value * 10.0).round() / 10.0)
    } else {
        None
    }
}

fn non_zero(value: u64) -> Option<u64> {
    (value > 0).then_some(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_percentages_instead_of_inventing_values() {
        assert_eq!(sanitize_percent(f32::NAN), None);
        assert_eq!(sanitize_percent(-1.0), None);
        assert_eq!(sanitize_percent(140.0), None);
        assert_eq!(sanitize_percent(42.26), Some(42.3));
    }

    #[test]
    fn prefers_system_volume_and_ignores_invalid_volumes() {
        let vols = [
            VolumeSample {
                is_system: false,
                total: 0,
                available: 0,
            },
            VolumeSample {
                is_system: false,
                total: 900,
                available: 100,
            },
            VolumeSample {
                is_system: true,
                total: 500,
                available: 50,
            },
            VolumeSample {
                is_system: false,
                total: 10,
                available: 20,
            },
        ];
        assert_eq!(select_system_volume(&vols).map(|v| v.total), Some(500));
        assert_eq!(select_system_volume(&vols[..2]).map(|v| v.total), Some(900));
        assert_eq!(select_system_volume(&[]), None);
    }

    #[test]
    fn live_snapshot_reports_real_values_or_explicit_absence() {
        let snap = collect_health_snapshot(1_700_000_000);
        assert_eq!(snap.schema_version, SNAPSHOT_SCHEMA_VERSION);
        for m in NOT_YET_MEASURABLE {
            assert!(snap.unavailable_metrics.contains(m));
        }
        if let (Some(total), Some(avail)) = (snap.memory_total_bytes, snap.memory_available_bytes) {
            assert!(avail <= total);
        }
        if let Some(cpu) = snap.cpu_usage_percent {
            assert!((0.0..=100.0).contains(&cpu));
        }
        let json = serde_json::to_string(&snap).expect("serialize");
        // No mount points or paths are ever serialised.
        assert!(!json.contains("\"/\""));
        assert!(!json.contains("mountPoint"));
    }
}
