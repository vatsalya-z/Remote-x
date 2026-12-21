# RemoteX — Phase 7.4: Webhook Platform & Delivery Controls

**Status:** Webhook registration, HMAC-SHA256 signing, SSRF & DNS-rebinding defenses, failure tracking, and circuit breaker (`disabled_failing` at 5 failures) implemented and verified in [`webhooks.service.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/developer-platform/webhooks.service.ts) and [`webhook-ssrf.util.ts`](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/apps/api/src/modules/developer-platform/webhook-ssrf.util.ts). Background job queue worker across restarts awaits persistent DB queue wiring.

- **Signed headers:** `X-RemoteX-Delivery-Id`, `X-RemoteX-Event`, `X-RemoteX-Signature: t=<unix>,v1=<hmac_sha256_hex>`.
- **SSRF blocks:** HTTPS-only, rejects embedded URL credentials, blocks `localhost`/`*.local`/`*.internal`, blocks private/loopback/link-local/metadata IPv4 (`127.0.0.0/8`, `10.0.0.0/8`, `169.254.0.0/16`, `172.16.0.0/12`, `192.168.0.0/16`, CGNAT, multicast) and IPv6 (`::1`, `fc00::/7`, `fe80::/10`, `ff00::/8`, IPv4-mapped `::ffff:*`), disables HTTP redirects (`redirect: 'error'`), and re-runs DNS resolution immediately before every outbound attempt.
- **Content rule:** `assertNoForbiddenDiagnosticKeys` rejects screen, clipboard, keystroke, password, or token fields.
