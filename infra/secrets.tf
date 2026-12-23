# ==============================================================================
# AWS SSM Parameter Store (Production Secrets & Runtime Config)
# ------------------------------------------------------------------------------
# Real secret values are intentionally managed outside Terraform state/Git.
# Populate them securely after `terraform apply`, e.g.:
#   aws ssm put-parameter --overwrite --type SecureString \
#     --name "/partyarcade/prod/redis_url" \
#     --value "rediss://default:STRONG_PASSWORD@your-redis-host:6379"
#   aws ssm put-parameter --overwrite --type SecureString \
#     --name "/partyarcade/prod/llm_api_key" \
#     --value "YOUR_PROVIDER_KEY"
# ==============================================================================

resource "aws_ssm_parameter" "cors_origin" {
  name        = "/${var.project_name}/${var.environment}/cors_origin"
  description = "Strict allowed HTTPS origin(s) for PartyArcade CORS & Socket.io"
  type        = "String"
  value       = var.cors_origin != "" ? var.cors_origin : "https://example.com"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "redis_url" {
  name        = "/${var.project_name}/${var.environment}/redis_url"
  description = "TLS-enabled Redis connection string (rediss://user:pass@host:6379)"
  type        = "SecureString"
  value       = "PLACEHOLDER_SET_VIA_AWS_CLI_OR_CONSOLE"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "trivia_api_url" {
  name        = "/${var.project_name}/${var.environment}/trivia_api_url"
  description = "HTTPS endpoint for Open Trivia DB API"
  type        = "String"
  value       = "https://opentdb.com/api.php"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "content_feed_url" {
  name        = "/${var.project_name}/${var.environment}/content_feed_url"
  description = "Optional HTTPS JSON feed URL for rolling trivia & word packs"
  type        = "String"
  value       = "https://raw.githubusercontent.com/Chrisztopher-dot/PartyArcade/main/docs/content-feed.json"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "require_redis_tls" {
  name        = "/${var.project_name}/${var.environment}/require_redis_tls"
  description = "Enforce rediss:// (TLS in transit) when connecting to managed Redis"
  type        = "String"
  value       = "true"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "llm_api_key" {
  name        = "/${var.project_name}/${var.environment}/llm_api_key"
  description = "Optional server-only LLM API key (leave placeholder if unused)"
  type        = "SecureString"
  value       = "PLACEHOLDER_UNUSED"

  lifecycle {
    ignore_changes = [value]
  }
}
