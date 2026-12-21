# RemoteX — Monitoring, Metrics & Centralized Logging

- **Metrics Endpoint:** `GET /api/v1/metrics` ([metrics.service.ts](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/apps/api/src/modules/metrics/metrics.service.ts))
- **Configs:** [prometheus.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/infrastructure/monitoring/prometheus.yml), [alerts.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/infrastructure/monitoring/alerts.yml), [loki-config.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/infrastructure/logging/loki-config.yml), [promtail-config.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/infrastructure/logging/promtail-config.yml)

## Telemetry & Privacy Boundaries
- **Prometheus Metrics**: `remotex_api_requests_total`, `remotex_auth_failures_total`, `remotex_active_sessions`, `remotex_billing_webhooks_total`, `remotex_process_rss_bytes`, `remotex_uptime_seconds`.
- **Redacted Logging**: `RedactedLogger` strips `sb_secret_*`, `sb_publishable_*`, `Bearer` JWTs, PostgreSQL URIs, `TURN_SHARED_SECRET`, `whsec_*`, and `rzp_*` before stdout/Promtail ingestion. Zero clipboard, keystroke, pixel, or private key logging.
- **Access Isolation**: `/api/v1/metrics`, Prometheus (`9090`), Loki (`3100`), and Grafana (`127.0.0.1:3005`) are blocked externally via Nginx and UFW rules.
