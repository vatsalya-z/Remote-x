# RemoteX — Production Deployment & Infrastructure Architecture

- **Compose Stack:** [docker-compose.prod.yml](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/infrastructure/docker/docker-compose.prod.yml)
- **API Image:** [Dockerfile.api](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/infrastructure/docker/Dockerfile.api)
- **Reverse Proxy:** [remotex.conf](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/infrastructure/nginx/remotex.conf)
- **Coturn Relay:** [turnserver.prod.conf](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/infrastructure/coturn/turnserver.prod.conf)
- **Firewall & Backups:** [ufw-firewall.sh](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes%20Zoom%20Digital/REMOTEX/infrastructure/deployment/ufw-firewall.sh), [backup-and-verify.sh](file:///Users/vatsalyabhardwaj/Desktop/Website%20Codes Zoom Digital/REMOTEX/infrastructure/scripts/backup-and-verify.sh)

## Service Separation & Database Boundary
- Managed **Supabase PostgreSQL + Supabase Auth** remain primary DB/Auth; no replacement local PostgreSQL container is deployed.
- Edge reverse proxy (`nginx`), API/Signaling (`api`), `redis`, `coturn`, `prometheus`, `loki`, `promtail`, and `grafana` communicate over isolated Docker bridge `remotex_internal`.

## Network Boundaries, Ports & Firewall Policy
- **Public Ports Only**: `80/tcp` (ACME/redirect), `443/tcp` (HTTPS + WSS + TURN-TLS), `3478/udp+tcp` (STUN/TURN), `49152:65535/udp` (TURN relay media).
- **Isolated / Blocked Externally**: Redis (`6379`), NestJS raw port (`4000`), Prometheus (`9090`), Loki (`3100`), Grafana (`127.0.0.1:3005` loopback tunnel only), `admin.remotex.io` (VPN CIDR allowlisted in Nginx), and `/api/v1/metrics`.
- **Coturn SSRF Mitigation**: Denies RFC1918 (`10/8`, `172.16/12`, `192.168/16`), loopback (`127/8`, `::1`), carrier-grade NAT (`100.64/10`), and cloud link-local metadata (`169.254/16`, `fe80::/10`). Allocates short-lived 600s HMAC-SHA1 credentials with `user-quota=12` and `no-cli`.

## Secret Management & Backups
- Runtime secrets stay in `/etc/remotex/api.env` (0600 permissions) on VPS or secret manager; never committed to Git.
- Automated logical backup template via `pg_dump --format=custom` + SHA-256 verification (`backup-and-verify.sh`) alongside Supabase managed PITR backups and Redis AOF persistence.
