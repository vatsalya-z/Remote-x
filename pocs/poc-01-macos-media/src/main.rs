use poc_01_macos_media::{
    preflight_screen_permission, request_screen_permission, run_live_capture_encode,
    run_synthetic_vt_benchmark,
};

fn arg_val(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mode = arg_val(&args, "--mode").unwrap_or_else(|| "synthetic-vt".to_string());
    let width: u32 = arg_val(&args, "--width")
        .and_then(|v| v.parse().ok())
        .unwrap_or(1920);
    let height: u32 = arg_val(&args, "--height")
        .and_then(|v| v.parse().ok())
        .unwrap_or(1080);
    let fps: u32 = arg_val(&args, "--fps")
        .and_then(|v| v.parse().ok())
        .unwrap_or(60);
    let bitrate_bps: u32 = arg_val(&args, "--bitrate")
        .and_then(|v| v.parse().ok())
        .unwrap_or(8_000_000);
    let duration_secs: f64 = arg_val(&args, "--duration")
        .and_then(|v| v.parse().ok())
        .unwrap_or(5.0);
    let also_decode = !has_flag(&args, "--no-decode");

    if mode == "check-permission" {
        let granted = preflight_screen_permission();
        println!("CGPreflightScreenCaptureAccess() = {granted}");
        return;
    }

    if mode == "request-permission" {
        let granted = request_screen_permission();
        println!("CGRequestScreenCaptureAccess() = {granted}");
        return;
    }

    let report = if mode == "live" {
        run_live_capture_encode(width, height, fps, bitrate_bps, duration_secs)
    } else {
        run_synthetic_vt_benchmark(width, height, fps, bitrate_bps, duration_secs, also_decode)
    };

    println!(
        "{}",
        serde_json::to_string_pretty(&report).expect("serialize report")
    );
    if report.exit_code != 0 {
        std::process::exit(1);
    }
}
