# RemoteX Phase 3 — Address Book (`Sub-Phase 3.8`)

- **Backend Module:** [address-book.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/address-book/address-book.service.ts), [address-book.controller.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/address-book/address-book.controller.ts)
- **Desktop Screen:** [AddressBookScreen.tsx](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/desktop/src/features/address-book/AddressBookScreen.tsx)

## Implemented Features & Isolation
- Endpoints: `GET /api/v1/address-book?q=...`, `POST /api/v1/address-book`, `PATCH /api/vats/address-book/:entryId` (`/api/v1/address-book/:entryId`), `DELETE /api/v1/address-book/:entryId`.
- **Ownership & Tenant Isolation**: Users may only save, search, edit, or delete entries targeting their own devices or shared organization devices (`FORBIDDEN_DEVICE_ACCESS` / `FORBIDDEN_ADDRESS_BOOK_ACCESS` enforced across users).
- **Live Hydration**: Merges real Redis `PresenceService` state (`online | offline | busy | ...`) and `lastConnectedAt` from `SessionsService` without exposing cross-tenant private data.
- **Database Policy**: Backed by existing `address_book` table + RLS `address_book_owner_isolation` from `0001_initial_schema.sql`.
