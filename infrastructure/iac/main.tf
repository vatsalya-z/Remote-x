# RemoteX Phase 8 Infrastructure-as-Code Skeleton (OpenTofu / Terraform)
# IMPORTANT: Declarative baseline ONLY — 0 cloud regions have been provisioned or applied.
# Do NOT hardcode secrets, Supabase keys, or TURN shared secrets in .tf or .tfvars files.
# Require explicit operator review + plan approval before running `tofu apply`.

terraform {
  required_version = ">= 1.7.0"
}

locals {
  active_regions = [
    for region, cfg in var.regions : region
    if cfg.enabled
  ]

  common_tags = {
    Project     = "remotex"
    Environment = var.environment
    ManagedBy   = "opentofu"
  }

  # Network boundary rules shared by all regional control-plane and TURN edge nodes.
  ingress_rules = [
    {
      name        = "https-api-signaling-and-turn-tls"
      protocol    = "tcp"
      port_range  = "443"
      cidr_blocks = ["0.0.0.0/0"]
    },
    {
      name        = "turn-stun-udp"
      protocol    = "udp"
      port_range  = "3478"
      cidr_blocks = ["0.0.0.0/0"]
    },
    {
      name        = "turn-tcp"
      protocol    = "tcp"
      port_range  = "3478"
      cidr_blocks = ["0.0.0.0/0"]
    },
    {
      name        = "coturn-relay-ephemeral-udp"
      protocol    = "udp"
      port_range  = "49152-65535"
      cidr_blocks = ["0.0.0.0/0"]
    },
    {
      name        = "ssh-operator-vpn-only"
      protocol    = "tcp"
      port_range  = "22"
      cidr_blocks = var.operator_vpn_cidrs
    },
  ]

  # Explicitly denied from public exposure on every regional deployment.
  private_only_ports = [
    "6379", # Redis (strictly internal Docker/VPC network)
    "3005", # Grafana (SSH tunnel / VPN loopback only)
    "9090", # Prometheus (internal only)
    "3100", # Loki (internal only)
  ]
}

output "planned_deployment_blueprint" {
  description = "Summary of enabled regions, firewall rules, and private-only ports (plan preview only; no cloud provider wired yet)."
  value = {
    environment        = var.environment
    supabase_region    = var.supabase_primary_region
    enabled_regions    = local.active_regions
    regional_configs   = var.regions
    ingress_rules      = local.ingress_rules
    private_only_ports = local.private_only_ports
    tags               = local.common_tags
    apply_gate         = "manual_operator_approval_required"
  }
}
