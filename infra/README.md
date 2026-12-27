# PartyArcade Infrastructure (Terraform / AWS)

This directory defines a modular, least-privilege AWS deployment blueprint for **PartyArcade**.

## Resources Provisioned
- **VPC** ([main.tf](main.tf)) with a public subnet (web/Docker host) and a reserved private subnet (for Amazon ElastiCache Redis or ECS Fargate tasks in larger deployments).
- **Security Groups**: Inbound traffic limited to HTTP (80) and HTTPS (443), optional restricted SSH, and an internal Redis SG accepting port `6379` exclusively from the app SG.
- **EC2 Docker Host** (Amazon Linux 2023) with encrypted gp3 EBS volume, IMDSv2 enforced (`http_put_response_hop_limit = 1`), and Docker + Docker Compose installed via `user_data`.
- **IAM Role** with `AmazonSSMManagedInstanceCore` (keyless shell via Session Manager), `CloudWatchAgentServerPolicy`, and scoped read-only access to `/partyarcade/<env>/*` in **SSM Parameter Store**.
- **AWS SSM Parameter Store** ([secrets.tf](secrets.tf)): Parameters for `cors_origin`, `redis_url` (`SecureString`), `trivia_api_url`, `content_feed_url`, `require_redis_tls`, optional LLM theme pack config (`llm_api_key` `SecureString`, `llm_api_url`, `llm_model`, `llm_rate_limit_max`, `llm_rate_limit_window_minutes`), and optional Sentry error tracking (`sentry_dsn` `SecureString`, `sentry_traces_sample_rate`, `vite_sentry_dsn`, `vite_sentry_traces_sample_rate`). All use `lifecycle { ignore_changes = [value] }` so real secret values never enter Git or Terraform state.
- **SSM → Docker Compose Sync**: [../scripts/sync-ssm-env.sh](../scripts/sync-ssm-env.sh) safely pulls `/partyarcade/<env>/*` into a mode-`600` `.env` file during CD, skipping `PLACEHOLDER_*` values and never printing secret values.
- **Optional AWS ALB with TLS 1.3** ([alb_tls.tf](alb_tls.tf)): Enable with `enable_alb_tls = true` and `acm_certificate_arn` for managed HTTPS termination (`ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09`) and HTTP→HTTPS `301` redirect.
- **Caddy TLS Config** ([Caddyfile](Caddyfile)): Used by `../docker-compose.prod.yml` for automatic Let's Encrypt HTTPS on single-node deployments.
- **CloudWatch** ([cloudwatch.tf](cloudwatch.tf)): Log Group (ready for `pino` JSON logs) + CPU utilization and status-check alarms.

## Usage
```bash
cd infra
cp terraform.tfvars.example terraform.tfvars
terraform init
terraform fmt -check -recursive
terraform validate
terraform plan
```

## Keyless CI/CD (AWS OIDC)
[.github/workflows/cd.yml](../.github/workflows/cd.yml) deploys over AWS SSM using OpenID Connect (`id-token: write`) — **no static AWS access keys** are stored in GitHub Secrets.

## Remote State Setup (Recommended for Teams)
1. Create an encrypted, versioned **S3 bucket** (block all public access).
2. Create a **DynamoDB table** with partition key `LockID` (String).
3. Uncomment the `backend "s3"` block in [versions.tf](versions.tf) and run `terraform init -migrate-state`.
