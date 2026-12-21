#!/usr/bin/env bash
# Baseline VPS Firewall Policy for RemoteX Edge Node (run interactively with sudo by operator)
set -euo pipefail

ufw default deny incoming
ufw default allow outgoing

# SSH (restrict to operator IP/VPN in production)
ufw allow 22/tcp comment 'SSH Admin'

# Nginx TLS & ACME Challenge
ufw allow 80/tcp comment 'HTTP Redirect / ACME'
ufw allow 443/tcp comment 'HTTPS API/Signaling & TURN-TLS'

# Coturn STUN/TURN UDP & UDP relay range
ufw allow 3478/udp comment 'STUN/TURN UDP'
ufw allow 3478/tcp comment 'STUN/TURN TCP'
ufw allow 49152:65535/udp comment 'TURN Relay Media Ports'

# Internal Redis (6379), NestJS (4000), Prometheus (9090), Loki (3100), Grafana (3005) stay blocked
ufw deny 6379/tcp comment 'Block external Redis'
ufw deny 4000/tcp comment 'Block direct API bypass'

echo "Review rules and enable interactively with: sudo ufw enable"
