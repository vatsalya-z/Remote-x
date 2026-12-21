# RemoteX Phase 3 — Ephemeral Redis Device Presence (`Sub-Phase 3.3`)

- **Backend Module:** [presence.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/presence/presence.service.ts), [redis-store.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/common/security/redis-store.service.ts)

## Architecture
- **Ephemeral Presence Store**: Stored exclusively in Redis under `presence:device:{deviceUuid}` with `SETEX` TTL (`45s` default; refreshed by signaling heartbeats every `15s`). Database booleans are **never** treated as authoritative real-time online status.
- **Explicit States**: `online`, `offline`, `connecting`, `busy`, `unavailable`.
- **Automatic Cleanup**: Unexpected crash/network drop expires the Redis key automatically after 45s; clean WebSocket close executes immediate `DEL` (`markOffline`), returning `offline` across multiple backend instances.
- **Live Verification**: Executed against local Redis server (`redis://127.0.0.1:16379`) inside `control-plane.integration.spec.ts`.
