use serde::Serialize;
use std::hint::black_box;
use std::time::Instant;

#[derive(Serialize)]
struct FrameTransferBenchmark {
    profile: &'static str,
    width: usize,
    height: usize,
    fps_target: u32,
    frames: usize,
    option_a_compressed_ipc_avg_us: f64,
    option_a_compressed_ipc_p95_us: f64,
    option_a_bandwidth_mb_s: f64,
    option_b_nv12_ipc_copy_avg_ms: f64,
    option_b_nv12_ipc_copy_p95_ms: f64,
    option_b_nv12_to_rgba_cpu_avg_ms: f64,
    option_b_nv12_to_rgba_cpu_p95_ms: f64,
    option_b_rgba_ipc_copy_avg_ms: f64,
    option_b_bandwidth_nv12_mb_s: f64,
    option_b_bandwidth_rgba_mb_s: f64,
}

fn p95(samples: &mut [f64]) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let idx = ((samples.len() as f64) * 0.95).floor() as usize;
    samples[idx.min(samples.len() - 1)]
}

#[inline(never)]
fn nv12_to_rgba_bt709(y_plane: &[u8], uv_plane: &[u8], rgba_out: &mut [u8], w: usize, h: usize) {
    for row in 0..h {
        let y_row = row * w;
        let uv_row = (row >> 1) * w;
        for col in 0..w {
            let y = (y_plane[y_row + col] as i32 - 16).max(0);
            let uv_idx = uv_row + (col & !1);
            let u = uv_plane[uv_idx] as i32 - 128;
            let v = uv_plane[uv_idx + 1] as i32 - 128;

            let c = 298 * y;
            let r = ((c + 409 * v + 128) >> 8).clamp(0, 255) as u8;
            let g = ((c - 100 * u - 208 * v + 128) >> 8).clamp(0, 255) as u8;
            let b = ((c + 516 * u + 128) >> 8).clamp(0, 255) as u8;

            let out = (y_row + col) * 4;
            rgba_out[out] = r;
            rgba_out[out + 1] = g;
            rgba_out[out + 2] = b;
            rgba_out[out + 3] = 255;
        }
    }
}

fn bench_profile(profile: &'static str, width: usize, height: usize, fps_target: u32, compressed_avg_bytes: usize, frames: usize) -> FrameTransferBenchmark {
    let nv12_len = (width * height * 3) / 2;
    let rgba_len = width * height * 4;

    let compressed_src = vec![0x41u8; compressed_avg_bytes];
    let mut compressed_dst = vec![0u8; compressed_avg_bytes];

    let mut y_plane = vec![0u8; width * height];
    let mut uv_plane = vec![128u8; (width * height) / 2];
    for (i, p) in y_plane.iter_mut().enumerate() {
        *p = ((i % 219) + 16) as u8;
    }
    for (i, p) in uv_plane.iter_mut().enumerate() {
        *p = (96 + (i % 64)) as u8;
    }
    let mut nv12_src = Vec::with_capacity(nv12_len);
    nv12_src.extend_from_slice(&y_plane);
    nv12_src.extend_from_slice(&uv_plane);
    let mut nv12_dst = vec![0u8; nv12_len];

    let mut rgba_buf = vec![0u8; rgba_len];
    let mut rgba_dst = vec![0u8; rgba_len];

    let mut opt_a_us = Vec::with_capacity(frames);
    let mut nv12_copy_ms = Vec::with_capacity(frames);
    let mut nv12_conv_ms = Vec::with_capacity(frames);
    let mut rgba_copy_ms = Vec::with_capacity(frames);

    for _ in 0..frames {
        let t0 = Instant::now();
        compressed_dst.copy_from_slice(black_box(&compressed_src));
        black_box(&compressed_dst);
        opt_a_us.push(t0.elapsed().as_secs_f64() * 1_000_000.0);

        let t1 = Instant::now();
        nv12_dst.copy_from_slice(black_box(&nv12_src));
        black_box(&nv12_dst);
        nv12_copy_ms.push(t1.elapsed().as_secs_f64() * 1000.0);

        let t2 = Instant::now();
        nv12_to_rgba_bt709(&y_plane, &uv_plane, &mut rgba_buf, width, height);
        black_box(&rgba_buf);
        nv12_conv_ms.push(t2.elapsed().as_secs_f64() * 1000.0);

        let t3 = Instant::now();
        rgba_dst.copy_from_slice(black_box(&rgba_buf));
        black_box(&rgba_dst);
        rgba_copy_ms.push(t3.elapsed().as_secs_f64() * 1000.0);
    }

    let avg = |xs: &[f64]| xs.iter().sum::<f64>() / xs.len() as f64;

    FrameTransferBenchmark {
        profile,
        width,
        height,
        fps_target,
        frames,
        option_a_compressed_ipc_avg_us: avg(&opt_a_us),
        option_a_compressed_ipc_p95_us: p95(&mut opt_a_us),
        option_a_bandwidth_mb_s: (compressed_avg_bytes * fps_target as usize) as f64 / (1024.0 * 1024.0),
        option_b_nv12_ipc_copy_avg_ms: avg(&nv12_copy_ms),
        option_b_nv12_ipc_copy_p95_ms: p95(&mut nv12_copy_ms),
        option_b_nv12_to_rgba_cpu_avg_ms: avg(&nv12_conv_ms),
        option_b_nv12_to_rgba_cpu_p95_ms: p95(&mut nv12_conv_ms),
        option_b_rgba_ipc_copy_avg_ms: avg(&rgba_copy_ms),
        option_b_bandwidth_nv12_mb_s: (nv12_len * fps_target as usize) as f64 / (1024.0 * 1024.0),
        option_b_bandwidth_rgba_mb_s: (rgba_len * fps_target as usize) as f64 / (1024.0 * 1024.0),
    }
}

fn main() -> anyhow::Result<()> {
    // Representative compressed frame sizes matching PoC #1 VideoToolbox measured 1080p60/720p30 outputs
    let results = vec![
        bench_profile("720p30", 1280, 720, 30, 8_500, 120),
        bench_profile("1080p30", 1920, 1080, 30, 16_000, 120),
        bench_profile("1080p60", 1920, 1080, 60, 24_000, 120),
    ];
    println!("{}", serde_json::to_string_pretty(&results)?);
    Ok(())
}
