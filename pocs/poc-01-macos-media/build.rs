fn main() {
    println!("cargo:rerun-if-changed=native/macos_media_shim.h");
    println!("cargo:rerun-if-changed=native/macos_media_shim.m");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("native/macos_media_shim.m")
            .include("native")
            .flag("-fobjc-arc")
            .flag("-Wno-deprecated-declarations")
            .compile("macos_media_shim");

        for fw in [
            "Foundation",
            "CoreGraphics",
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
