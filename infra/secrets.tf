# ==============================================================================
# AWS SSM Parameter Store (Production Secrets & Runtime Config)
# ------------------------------------------------------------------------------
# Real secret values are intentionally managed outside Terraform state/Git.
# Populate optional/secret values securely after `terraform apply`, e.g.:
#   aws ssm put-parameter --overwrite --type SecureString \
#     --name "/partyarcade/prod/redis_url" \
#     --value "rediss://default:STRONG_PASSWORD@your-redis-host:6379"
#   aws ssm put-parameter --overwrite --type SecureString \
#     --name "/partyarcade/prod/llm_api_key" \
#     --value "YOUR_FREE_GEMINI_KEY"
#   aws ssm put-parameter --overwrite --type SecureString \
#     --name "/partyarcade/prod/sentry_dsn" \
#     --value "https://PUBLIC@oXXXX.ingest.sentry.io/PROJECT_ID"
#   aws ssm put-parameter --overwrite --type String \
#     --name "/partyarcade/prod/vite_sentry_dsn" \
#     --value "https://PUBLIC@oXXXX.ingest.sentry.io/PROJECT_ID"
#
# During deployment, `scripts/sync-ssm-env.sh` pulls these parameters into a
# mode-600 `.env` file while skipping PLACEHOLDER_* values.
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
  description = "Optional server-only LLM API key (e.g. free Google Gemini key; leave placeholder if unused)"
  type        = "SecureString"
  value       = "PLACEHOLDER_UNUSED"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "llm_api_url" {
  name        = "/${var.project_name}/${var.environment}/llm_api_url"
  description = "Optional HTTPS OpenAI-compatible chat completions URL (defaults to Google Gemini)"
  type        = "String"
  value       = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "llm_model" {
  name        = "/${var.project_name}/${var.environment}/llm_model"
  description = "Optional LLM model name for themed pack generation"
  type        = "String"
  value       = "gemini-2.5-flash"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "llm_rate_limit_max" {
  name        = "/${var.project_name}/${var.environment}/llm_rate_limit_max"
  description = "Strict per-IP max requests for POST /api/packs/generate per window"
  type        = "String"
  value       = "5"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "llm_rate_limit_window_minutes" {
  name        = "/${var.project_name}/${var.environment}/llm_rate_limit_window_minutes"
  description = "Rate-limit window in minutes for POST /api/packs/generate"
  type        = "String"
  value       = "15"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "sentry_dsn" {
  name        = "/${var.project_name}/${var.environment}/sentry_dsn"
  description = "Optional server-only Sentry DSN (leave placeholder to keep Sentry disabled)"
  type        = "SecureString"
  value       = "PLACEHOLDER_UNUSED"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "sentry_traces_sample_rate" {
  name        = "/${var.project_name}/${var.environment}/sentry_traces_sample_rate"
  description = "Optional server Sentry traces sample rate (0.0-1.0, low default for free tier)"
  type        = "String"
  value       = "0.05"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "vite_sentry_dsn" {
  name        = "/${var.project_name}/${var.environment}/vite_sentry_dsn"
  description = "Optional public client Sentry ingest DSN (never put auth tokens here!)"
  type        = "String"
  value       = "PLACEHOLDER_UNUSED"

  lifecycle {
    ignore_changes = [value]
  }
}

resource "aws_ssm_parameter" "vite_sentry_traces_sample_rate" {
  name        = "/${var.project_name}/${var.environment}/vite_sentry_traces_sample_rate"
  description = "Optional client Sentry traces sample rate (0.0-1.0, low default for free tier)"
  type        = "String"
  value       = "0.05"

  lifecycle {
    ignore_changes = [value]
  }
}
