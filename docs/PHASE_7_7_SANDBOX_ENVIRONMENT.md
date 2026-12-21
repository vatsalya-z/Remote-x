# RemoteX — Phase 7.7: Developer Sandbox & Test Environment

**Status:** Environment isolation, simulated `sbx-dev-*` devices, and synthetic webhook dispatcher implemented and verified (`phase7-developer-platform.spec.ts`).

- Sandbox applications receive `rx_cid_sbx_*` / `rx_sec_sbx_*` credentials.
- Sandbox OAuth tokens see **only** synthetic devices marked `isSimulatedSandboxData: true` (`sbx-dev-<appPrefix>-01`, `-02`) and read simulated health snapshots.
- Any attempt by a sandbox token to read/modify a real production `deviceUuid`, `orgId`, or `sessionId` fails with `403 SANDBOX_ENVIRONMENT_ISOLATION`.
- Production tokens calling `POST /api/v1/public/sandbox/simulate-event` are rejected with `403 SANDBOX_ENVIRONMENT_ISOLATION`.
- Sandbox applications never touch live remote desktop sessions.
