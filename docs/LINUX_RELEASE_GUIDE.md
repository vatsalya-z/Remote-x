# RemoteX — Linux Release & Distribution Guide

- **Tauri Config:** [tauri.conf.json](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/desktop/src-tauri/tauri.conf.json)

## Package Formats & Runtime Dependencies
- Targets **`.deb`**, **`.rpm`**, and **`.AppImage`**.
- Declared shared library dependencies: `libwebkit2gtk-4.1-0` / `webkit2gtk4.1`, `libpipewire-0.3-0` / `pipewire-libs`, `libx11-6`.

## Support Boundaries & Validation Status
- Target test matrix: Ubuntu 22.04/24.04 LTS, Debian 12, Fedora 40/41 (GNOME & KDE Plasma 6, Wayland & X11 evaluated separately).
- GPG repository signing and `.deb`/`.rpm`/`.AppImage` install/upgrade/uninstall, Secret Service (`oo7`), and portal prompt QA have **NOT** been executed due to lack of Linux VM/hardware (**BLOCKED**). Do not claim universal Linux distro compatibility.
