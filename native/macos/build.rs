fn main() {
    println!("cargo:rerun-if-changed=native/macos_bridge.h");
    println!("cargo:rerun-if-changed=native/macos_bridge.m");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("native/macos_bridge.m")
            .include("native")
            .flag("-fobjc-arc")
            .flag("-Wno-deprecated-declarations")
            .compile("remotex_macos_bridge");

        for fw in [
            "AppKit",
            "Foundation",
            "CoreGraphics",
            "ApplicationServices",
            "CoreMedia",
            "CoreVideo",
            "VideoToolbox",
            "ScreenCaptureKit",
            "IOSurface",
        ] {
            println!("cargo:rustc-link-lib=framework={fw}");
        }
    }
}
