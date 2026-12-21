variable "environment" {
  description = "Target deployment environment (staging or production)."
  type        = string
  default     = "staging"

  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "supabase_primary_region" {
  description = "Managed Supabase PostgreSQL primary region (external to this IaC stack)."
  type        = string
  default     = "ap-south-1"
}

variable "operator_vpn_cidrs" {
  description = "Authorized operator WireGuard/VPN CIDRs allowed to reach SSH and internal admin endpoints."
  type        = list(string)
  default     = ["10.8.0.0/24"]
}

variable "regions" {
  description = "Regional capacity and enablement flags. Keep enabled=false until regional rollout is approved."
  type = map(object({
    enabled            = bool
    api_replicas       = number
    turn_nodes         = number
    max_allocations    = number
    max_bandwidth_mbps = number
    data_residency     = string
  }))
  default = {
    "ap-south-1" = {
      enabled            = false
      api_replicas       = 2
      turn_nodes         = 2
      max_allocations    = 500
      max_bandwidth_mbps = 1000
      data_residency     = "IN"
    }
    "ap-southeast-1" = {
      enabled            = false
      api_replicas       = 2
      turn_nodes         = 1
      max_allocations    = 500
      max_bandwidth_mbps = 1000
      data_residency     = "SG"
    }
    "eu-central-1" = {
      enabled            = false
      api_replicas       = 2
      turn_nodes         = 2
      max_allocations    = 500
      max_bandwidth_mbps = 1000
      data_residency     = "EU"
    }
    "us-east-1" = {
      enabled            = false
      api_replicas       = 2
      turn_nodes         = 2
      max_allocations    = 500
      max_bandwidth_mbps = 1000
      data_residency     = "US"
    }
  }
}
