#!/usr/bin/env bash
# ==============================================================================
# Sync AWS SSM Parameter Store (/partyarcade/<env>/*) into a hardened .env file
# ------------------------------------------------------------------------------
# Security guarantees:
#   - umask 077 & chmod 600 on the generated .env file (atomic temp-file swap)
#   - Never prints parameter values to stdout/stderr
#   - Strictly allow-lists known environment variable names
#   - Rejects any VITE_* variable matching secret/key/token/password patterns
#   - Skips PLACEHOLDER_* values so unused optional features stay disabled
#   - Strips control characters/newlines to prevent .env injection
# ==============================================================================
set -euo pipefail
umask 077

DEPLOY_ENV="${1:-prod}"
AWS_REGION="${2:-eu-north-1}"
PROJECT_NAME="${3:-partyarcade}"
OUT_FILE="${4:-.env}"

if [[ ! "$DEPLOY_ENV" =~ ^[a-z0-9-]+$ ]]; then
  echo "Invalid environment name: $DEPLOY_ENV" >&2
  exit 1
fi
if [[ ! "$AWS_REGION" =~ ^[a-z0-9-]+$ ]]; then
  echo "Invalid AWS region: $AWS_REGION" >&2
  exit 1
fi
if [[ ! "$PROJECT_NAME" =~ ^[a-z0-9-]+$ ]]; then
  echo "Invalid project name: $PROJECT_NAME" >&2
  exit 1
fi

PREFIX="/${PROJECT_NAME}/${DEPLOY_ENV}/"

TMP_FILE="$(mktemp "${OUT_FILE}.XXXXXX")"
trap 'rm -f "$TMP_FILE"' EXIT

# Preserve existing non-SSM runtime values (e.g. DOMAIN, REDIS_PASSWORD) if set
if [[ -f "$OUT_FILE" ]]; then
  for keep_key in DOMAIN REDIS_PASSWORD; do
    existing_line="$(grep -E "^${keep_key}=" "$OUT_FILE" | tail -n 1 || true)"
    if [[ -n "$existing_line" ]]; then
      printf '%s\n' "$existing_line" >> "$TMP_FILE"
    fi
  done
fi

PARAMS_JSON="$(aws ssm get-parameters-by-path \
  --region "$AWS_REGION" \
  --path "$PREFIX" \
  --recursive \
  --with-decryption \
  --output json)"

# Allow-list parameter -> .env mapping; strip CR/LF; skip PLACEHOLDER_* values
printf '%s' "$PARAMS_JSON" | jq -r '
  .Parameters[]
  | (.Name | split("/") | last | ascii_upcase) as $key
  | select($key | IN(
      "CORS_ORIGIN",
      "REDIS_URL",
      "TRIVIA_API_URL",
      "CONTENT_FEED_URL",
      "REQUIRE_REDIS_TLS",
      "LLM_API_KEY",
      "LLM_API_URL",
      "LLM_MODEL",
      "LLM_RATE_LIMIT_MAX",
      "LLM_RATE_LIMIT_WINDOW_MINUTES",
      "SENTRY_DSN",
      "SENTRY_TRACES_SAMPLE_RATE",
      "VITE_SENTRY_DSN",
      "VITE_SENTRY_TRACES_SAMPLE_RATE"
    ))
  | select(($key | test("^VITE_.*(SECRET|KEY|TOKEN|PASSWORD|CREDENTIAL|PRIVATE)")) | not)
  | (.Value | gsub("[\r\n]"; "")) as $val
  | if ($val | startswith("PLACEHOLDER_")) then "\($key)=" else "\($key)=\($val)" end
' >> "$TMP_FILE"

chmod 600 "$TMP_FILE"
mv "$TMP_FILE" "$OUT_FILE"
echo "Synced SSM parameters from ${PREFIX} into ${OUT_FILE} (mode 600)."
