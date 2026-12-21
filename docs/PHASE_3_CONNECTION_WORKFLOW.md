# RemoteX Phase 3 — Connection Request Workflow (`Sub-Phase 3.4`)

- **Backend Module:** [connection-requests.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/connection-requests/connection-requests.service.ts), [connection-requests.controller.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/connection-requests/connection-requests.controller.ts)
- **Desktop Modal:** [HostApprovalModal.tsx](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/desktop/src/components/HostApprovalModal.tsx)

## Lifecycle & Safeguards
1. Viewer calls `POST /api/v1/sessions/request` with authenticated account + active requester `deviceUuid` and 9-digit `targetPublicDeviceId`.
2. Backend checks requester ownership, rejects self-connections (`409`), rejects `unattended: true` (`403 UNATTENDED_OUT_OF_SCOPE`), validates target is active (non-revoked), checks live Redis presence (`state === 'online'`), prevents duplicate active pending requests (`409`), applies `20 req/min` rate limiting, and sets a 60s expiration (`expiresAt`).
3. Host receives real-time `session.request.incoming` push over `/v1/ws` and inspects incoming viewer metadata + requested capabilities in `HostApprovalModal`.
4. Only the authenticated host owner can call `POST /api/v1/sessions/requests/:requestId/respond` (`approve` / `reject`).
5. **Least Privilege Intersection**: On `approve`, elevated permissions (`control`, `clipboard`, `fileTransfer`, `multiMonitor`) default to `false` unless explicitly enabled by the host decision. Approval creates an authorized session + ephemeral Coturn credentials.
6. Supports `pending`, `approved`, `rejected`, `expired`, and `canceled`.
