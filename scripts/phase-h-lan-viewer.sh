#!/usr/bin/env bash
set -euo pipefail

# Launches RemoteX Tauri desktop viewer on MacBook Neo (Apple A18 Pro / macOS 27.0.1)
# pointing at the Mac M1 host control plane over same Wi-Fi LAN.

HOST_IP="${1:-192.168.1.6}"
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

echo "[Phase H Viewer] Connecting to Host Control Plane at http://${HOST_IP}:4000/api/v1"
export VITE_API_BASE_URL="http://${HOST_IP}:4000/api/v1"
export VITE_WS_SIGNALING_URL="ws://${HOST_IP}:4000/v1/ws"

CI=true pnpm --filter @remotex/desktop tauri:dev
