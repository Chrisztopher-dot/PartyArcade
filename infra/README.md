# PartyArcade Infrastructure (Terraform / AWS)

This directory defines a modular, least-privilege AWS deployment blueprint for **PartyArcade**.

## Resources Provisioned
- **VPC** with a public subnet (web/Docker host) and a reserved private subnet (for Amazon ElastiCache Redis or ECS Fargate tasks in larger deployments).
- **Security Groups**: Inbound traffic limited to HTTP (80) and HTTPS (443), optional restricted SSH, and an internal Redis SG accepting port `6379` exclusively from the app SG.
- **EC2 Docker Host** (Amazon Linux 2023) with encrypted EBS volume, IMDSv2 enforced, and Docker + Docker Compose installed via `user_data`.
- **IAM Role** with `AmazonSSMManagedInstanceCore` (keyless shell via Session Manager), `CloudWatchAgentServerPolicy`, and scoped read-only access to `/partyarcade/<env>/*` in **SSM Parameter Store**.
- **CloudWatch** Log Group (ready for `pino` JSON logs) + CPU utilization and status-check alarms.

## Usage
```bash
cd infra
cp terraform.tfvars.example terraform.tfvars
terraform init
terraform fmt -check
terraform validate
terraform plan
```

## Remote State Setup (Recommended for Teams)
To share state safely and prevent concurrent applies:
1. Create an encrypted, versioned **S3 bucket** (block all public access).
2. Create a **DynamoDB table** with partition key `LockID` (String).
3. Uncomment the `backend "s3"` block in `versions.tf` and run `terraform init -migrate-state`.

## Secrets Management in Production
- Store `REDIS_URL`, `CORS_ORIGIN`, `TRIVIA_API_URL`, and optional `LLM_API_KEY` in **AWS SSM Parameter Store (SecureString)** or **AWS Secrets Manager**.
- Fetch them at deploy time on the host or inject them as ECS task secrets — never bake secrets into Docker images or commit `.env` / `*.tfvars`.
