#!/usr/bin/env bash
set -euo pipefail

# RemoteX Phase H LAN Host Launcher (macOS / Bash 3.2 compatible)
# Starts local Coturn (UDP/TCP 3478, no TLS), NestJS API (0.0.0.0:4000 + /v1/ws),
# and the RemoteX Tauri desktop host app (remotex-desktop).

export PATH="/opt/homebrew/bin:${HOME}/.cargo/bin:${PATH}"

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

LOG_DIR="${ROOT_DIR}/.logs/phase-h-host"
COTURN_LOG="${LOG_DIR}/coturn.log"
COTURN_PIDFILE="${LOG_DIR}/turnserver.pid"
API_LOG="${LOG_DIR}/api.log"
TAURI_LOG="${LOG_DIR}/tauri.log"

mkdir -p "$LOG_DIR"
: > "$COTURN_LOG"
: > "$API_LOG"
: > "$TAURI_LOG"
rm -f "$COTURN_PIDFILE"

COTURN_PID=""
API_PID=""
TAURI_PID=""
TAIL_PID=""
CLEANUP_DONE=0

collect_descendants() {
  local parent="$1"
  local child
  for child in $(pgrep -P "$parent" 2>/dev/null || true); do
    collect_descendants "$child"
    echo "$child"
  done
}

terminate_pid_tree() {
  local root_pid="$1"
  local label="$2"
  if [ -z "$root_pid" ]; then
    return 0
  fi
  if ! kill -0 "$root_pid" 2>/dev/null; then
    return 0
  fi

  local pids
  pids="$(collect_descendants "$root_pid") ${root_pid}"
  echo "[Phase H Host] Stopping ${label} (PID ${root_pid})..."
  for p in $pids; do
    kill -TERM "$p" 2>/dev/null || true
  done

  local waited=0
  while [ "$waited" -lt 20 ]; do
    local still_alive=0
    for p in $pids; do
      if kill -0 "$p" 2>/dev/null; then
        still_alive=1
        break
      fi
    done
    if [ "$still_alive" -eq 0 ]; then
      break
    fi
    sleep 0.1
    waited=$((waited + 1))
  done

  for p in $pids; do
    if kill -0 "$p" 2>/dev/null; then
      kill -KILL "$p" 2>/dev/null || true
    fi
  done
  wait "$root_pid" 2>/dev/null || true
}

cleanup() {
  local exit_code=$?
  if [ "$CLEANUP_DONE" -eq 1 ]; then
    return 0
  fi
  CLEANUP_DONE=1
  trap - EXIT INT TERM

  set +e
  terminate_pid_tree "$TAIL_PID" "log tail"
  terminate_pid_tree "$TAURI_PID" "Tauri desktop app"
  terminate_pid_tree "$API_PID" "NestJS API"
  terminate_pid_tree "$COTURN_PID" "Coturn"
  rm -f "$COTURN_PIDFILE"
  set -e

  if [ "$exit_code" -ne 0 ]; then
    echo "[Phase H Host] Exited with status ${exit_code}. Logs preserved in ${LOG_DIR}/" >&2
  fi
  exit "$exit_code"
}

trap cleanup EXIT INT TERM

require_cmd() {
  local cmd="$1"
  local hint="$2"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "[Phase H Host] ERROR: Required command '${cmd}' not found. ${hint}" >&2
    exit 1
  fi
}

check_port_free() {
  local proto="$1"
  local port="$2"
  local purpose="$3"
  local lsof_flag="-iTCP:${port} -sTCP:LISTEN"
  if [ "$proto" = "UDP" ]; then
    lsof_flag="-iUDP:${port}"
  fi
  # shellcheck disable=SC2086
  local matches
  matches="$(lsof -nP $lsof_flag 2>/dev/null || true)"
  if [ -n "$matches" ]; then
    echo "[Phase H Host] ERROR: ${proto} port ${port} (${purpose}) is already in use:" >&2
    echo "$matches" >&2
    echo "[Phase H Host] Stop the conflicting process manually or free port ${port} and retry." >&2
    exit 1
  fi
}

echo "[Phase H Host] Validating required tools..."
require_cmd node "Install Node.js 20+."
require_cmd pnpm "Install pnpm via corepack or Homebrew."
require_cmd cargo "Install Rust toolchain (rustup)."
require_cmd curl "Install curl."
require_cmd lsof "Required for port availability and Coturn binding checks."
require_cmd pgrep "Required for scoped child process cleanup."

TURNSERVER_BIN=""
if [ -x /opt/homebrew/bin/turnserver ]; then
  TURNSERVER_BIN="/opt/homebrew/bin/turnserver"
elif command -v turnserver >/dev/null 2>&1; then
  TURNSERVER_BIN="$(command -v turnserver)"
else
  echo "[Phase H Host] ERROR: Coturn 'turnserver' not found. Install via 'brew install coturn'." >&2
  exit 1
fi

if [ ! -f "${ROOT_DIR}/apps/api/.env" ] && [ ! -f "${ROOT_DIR}/.env" ]; then
  echo "[Phase H Host] ERROR: Missing environment file. Expected apps/api/.env (or .env) with Supabase keys." >&2
  exit 1
fi

if [ -z "${HOST_IP:-}" ]; then
  HOST_IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || true)"
fi
if [ -z "$HOST_IP" ]; then
  if [ "${ALLOW_LOOPBACK_HOST:-0}" = "1" ]; then
    HOST_IP="127.0.0.1"
    echo "[Phase H Host] WARNING: No Wi-Fi IP found; ALLOW_LOOPBACK_HOST=1 set, using 127.0.0.1."
  else
    echo "[Phase H Host] ERROR: Could not detect Wi-Fi LAN IP on en0/en1." >&2
    echo "[Phase H Host] Connect to Wi-Fi or re-run with HOST_IP=<lan-ip> (or ALLOW_LOOPBACK_HOST=1 for local testing)." >&2
    exit 1
  fi
fi

API_PORT=4000
VITE_PORT=1420
TURN_PORT=3478
NODE_ENV_VALUE="${NODE_ENV:-development}"
API_HEALTH_URL="http://${HOST_IP}:${API_PORT}/api/v1/health"
API_REGISTER_URL="http://${HOST_IP}:${API_PORT}/api/v1/devices/register"
WS_URL="ws://${HOST_IP}:${API_PORT}/v1/ws"

echo "[Phase H Host] Detected LAN IP: ${HOST_IP}"
echo "[Phase H Host] API URL:         http://${HOST_IP}:${API_PORT}/api/v1"
echo "[Phase H Host] Health URL:      ${API_HEALTH_URL}"
echo "[Phase H Host] Signaling URL:   ${WS_URL}"
echo "[Phase H Host] Logs directory:  ${LOG_DIR}"

echo "[Phase H Host] Checking port availability..."
check_port_free TCP "$API_PORT" "NestJS API"
check_port_free TCP "$VITE_PORT" "Tauri Vite dev server"
check_port_free UDP "$TURN_PORT" "Coturn STUN/TURN UDP"
check_port_free TCP "$TURN_PORT" "Coturn STUN/TURN TCP"

# Single consistent TURN authentication method matching RelayService HMAC-SHA1:
# --use-auth-secret + --static-auth-secret (never combined with --lt-cred-mech).
TURN_SECRET="${TURN_SHARED_SECRET:-phase-h-lan-turn-secret}"

COTURN_ARGS=(
  -n
  --no-tls
  --simple-log
  --no-stdout-log
  "--log-file=${COTURN_LOG}"
  "--pidfile=${COTURN_PIDFILE}"
  --realm=remotex.local
  --listening-ip=0.0.0.0
  "--relay-ip=${HOST_IP}"
  "--external-ip=${HOST_IP}"
  "--listening-port=${TURN_PORT}"
  --use-auth-secret
  "--static-auth-secret=${TURN_SECRET}"
  --min-port=49200
  --max-port=49400
)

if [ "$NODE_ENV_VALUE" != "production" ]; then
  COTURN_ARGS+=(--allow-loopback-peers)
fi

echo "[Phase H Host] Starting local Coturn on UDP/TCP ${HOST_IP}:${TURN_PORT} (--no-tls; TURN/TLS not enabled without a TLS cert)..."
echo "[Phase H Host] WebRTC media/DataChannels remain DTLS-SRTP encrypted end-to-end."
"$TURNSERVER_BIN" "${COTURN_ARGS[@]}" &
COTURN_PID=$!

COTURN_READY=0
COTURN_ATTEMPTS=0
while [ "$COTURN_ATTEMPTS" -lt 20 ]; do
  if ! kill -0 "$COTURN_PID" 2>/dev/null; then
    echo "[Phase H Host] ERROR: Coturn exited prematurely. Log output:" >&2
    cat "$COTURN_LOG" >&2 || true
    exit 1
  fi
  if lsof -nP -a -p "$COTURN_PID" -iUDP:"$TURN_PORT" >/dev/null 2>&1; then
    COTURN_READY=1
    break
  fi
  sleep 0.25
  COTURN_ATTEMPTS=$((COTURN_ATTEMPTS + 1))
done

if [ "$COTURN_READY" -ne 1 ]; then
  echo "[Phase H Host] ERROR: Coturn did not bind UDP port ${TURN_PORT} in time. Log output:" >&2
  cat "$COTURN_LOG" >&2 || true
  exit 1
fi

if grep -q " ERROR " "$COTURN_LOG"; then
  echo "[Phase H Host] ERROR: Coturn reported startup error(s) in ${COTURN_LOG}:" >&2
  grep " ERROR " "$COTURN_LOG" >&2 || true
  exit 1
fi
echo "[Phase H Host] Coturn is running (PID ${COTURN_PID}) and bound to UDP/${TURN_PORT}."

export HOST=0.0.0.0
export PORT="$API_PORT"
export TURN_SHARED_SECRET="$TURN_SECRET"
export TURN_URLS="turn:${HOST_IP}:${TURN_PORT}?transport=udp"
export VITE_API_BASE_URL="http://${HOST_IP}:${API_PORT}/api/v1"
export VITE_WS_SIGNALING_URL="$WS_URL"

echo "[Phase H Host] Building @remotex/api..."
CI=true pnpm --filter @remotex/api build

echo "[Phase H Host] Starting NestJS API (HOST=0.0.0.0 PORT=${API_PORT})..."
node "${ROOT_DIR}/apps/api/dist/main.js" >"$API_LOG" 2>&1 &
API_PID=$!

API_READY=0
HEALTH_BODY=""
API_ATTEMPTS=0
while [ "$API_ATTEMPTS" -lt 50 ]; do
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "[Phase H Host] ERROR: NestJS API exited prematurely. Log output:" >&2
    cat "$API_LOG" >&2 || true
    exit 1
  fi
  HEALTH_RESPONSE="$(curl -sS -w '\n%{http_code}' --max-time 2 "$API_HEALTH_URL" 2>/dev/null || true)"
  HEALTH_CODE="$(printf '%s' "$HEALTH_RESPONSE" | tail -n 1)"
  HEALTH_BODY="$(printf '%s' "$HEALTH_RESPONSE" | sed '$d')"
  if [ "$HEALTH_CODE" = "200" ] && printf '%s' "$HEALTH_BODY" | grep -q '"service":"remotex-api"'; then
    API_READY=1
    break
  fi
  sleep 0.5
  API_ATTEMPTS=$((API_ATTEMPTS + 1))
done

if [ "$API_READY" -ne 1 ]; then
  echo "[Phase H Host] ERROR: NestJS API health check failed at ${API_HEALTH_URL}. Log output:" >&2
  cat "$API_LOG" >&2 || true
  exit 1
fi

echo "[Phase H Host] NestJS API healthy (PID ${API_PID}): ${HEALTH_BODY}"

REG_HTTP_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 -X POST "$API_REGISTER_URL" -H 'Content-Type: application/json' -d '{}' || true)"
if [ "$REG_HTTP_CODE" != "401" ]; then
  echo "[Phase H Host] ERROR: Expected HTTP 401 from unauthenticated POST ${API_REGISTER_URL}, got '${REG_HTTP_CODE}'." >&2
  cat "$API_LOG" >&2 || true
  exit 1
fi
echo "[Phase H Host] Device registration endpoint verified (unauthenticated POST returned HTTP ${REG_HTTP_CODE})."

WS_CHECK_OUT="$(
  node -e '
    const wsPath = require.resolve("ws", { paths: [process.argv[1]] });
    const WebSocket = require(wsPath);
    const ws = new WebSocket(process.argv[2]);
    const timer = setTimeout(() => {
      console.error("Timed out waiting for auth.challenge");
      ws.terminate();
      process.exit(1);
    }, 5000);
    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(String(data));
        if (msg.type === "auth.challenge" && msg.payload && msg.payload.nonce) {
          clearTimeout(timer);
          console.log("auth.challenge ok");
          ws.close();
          process.exit(0);
        }
      } catch (err) {
        clearTimeout(timer);
        console.error(String(err));
        ws.terminate();
        process.exit(1);
      }
    });
    ws.on("error", (err) => {
      clearTimeout(timer);
      console.error(String(err));
      process.exit(1);
    });
  ' "${ROOT_DIR}/apps/api" "$WS_URL" 2>&1
)" || {
  echo "[Phase H Host] ERROR: WebSocket signaling probe failed at ${WS_URL}: ${WS_CHECK_OUT}" >&2
  exit 1
}
echo "[Phase H Host] WebSocket signaling verified at ${WS_URL} (${WS_CHECK_OUT})."

echo "[Phase H Host] Launching RemoteX Tauri Desktop App (default-run: remotex-desktop)..."
tail -n +1 -f "$TAURI_LOG" &
TAIL_PID=$!

CI=true pnpm --filter @remotex/desktop tauri:dev >"$TAURI_LOG" 2>&1 &
TAURI_PID=$!

wait "$TAURI_PID"
TAURI_EXIT=$?
exit "$TAURI_EXIT"
