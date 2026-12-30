fn main() {
    println!("cargo:rerun-if-changed=native/macos_bridge.h");
    println!("cargo:rerun-if-changed=native/macos_bridge.m");
    println!("cargo:rerun-if-env-changed=MACOSX_DEPLOYMENT_TARGET");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        let arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap_or_default();
        let env_target = std::env::var("MACOSX_DEPLOYMENT_TARGET").ok();
        let min_os = if arch == "aarch64" {
            match env_target.as_deref() {
                Some(v) => {
                    let major: u32 = v
                        .split('.')
                        .next()
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(11);
                    if major < 11 {
                        "11.0".to_string()
                    } else {
                        v.to_string()
                    }
                }
                None => "11.0".to_string(),
            }
        } else {
            env_target.unwrap_or_else(|| "10.15".to_string())
        };

        cc::Build::new()
            .file("native/macos_bridge.m")
            .include("native")
            .flag("-fobjc-arc")
            .flag(format!("-mmacosx-version-min={min_os}"))
            .flag("-Wno-deprecated-declarations")
            .compile("remotex_macos_bridge");

        // ScreenCaptureKit (macOS 12.3+) is loaded dynamically via dlopen/NSClassFromString
        // so the binary never hard-links a 12.3+ framework and runs on macOS 10.15+.
        for fw in [
            "AppKit",
            "Foundation",
            "CoreGraphics",
            "ApplicationServices",
            "CoreMedia",
            "CoreVideo",
            "VideoToolbox",
            "IOSurface",
        ] {
            println!("cargo:rustc-link-lib=framework={fw}");
        }
    }
}
