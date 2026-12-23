variable "aws_region" {
  description = "AWS region to deploy PartyArcade infrastructure"
  type        = string
  default     = "eu-north-1"
}

variable "project_name" {
  description = "Project prefix used for naming AWS resources"
  type        = string
  default     = "partyarcade"
}

variable "environment" {
  description = "Deployment environment (dev, staging, prod)"
  type        = string
  default     = "prod"
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC"
  type        = string
  default     = "10.0.0.0/16"
}

variable "public_subnet_cidr" {
  description = "CIDR block for the public subnet (Nginx / Docker host or ALB)"
  type        = string
  default     = "10.0.1.0/24"
}

variable "private_subnet_cidr" {
  description = "CIDR block for the private subnet (reserved for ElastiCache Redis / ECS tasks in scaled setup)"
  type        = string
  default     = "10.0.2.0/24"
}

variable "instance_type" {
  description = "EC2 instance type for cost-effective Docker Compose deployment"
  type        = string
  default     = "t3.micro"
}

variable "allowed_ssh_cidr" {
  description = "Optional CIDR allowed for SSH (leave empty to rely on AWS Systems Manager Session Manager — recommended!)"
  type        = string
  default     = ""
}

variable "log_retention_days" {
  description = "CloudWatch log retention in days"
  type        = number
  default     = 14
}

variable "cpu_alarm_threshold" {
  description = "CPU utilization percentage that triggers the CloudWatch alarm"
  type        = number
  default     = 80
}

variable "cors_origin" {
  description = "Strict HTTPS origin(s) allowed for CORS & Socket.io (e.g. https://partyarcade.example.com)"
  type        = string
  default     = ""
}

variable "enable_alb_tls" {
  description = "Enable Application Load Balancer with TLS 1.3 termination and HTTP->HTTPS redirect"
  type        = bool
  default     = false
}

variable "acm_certificate_arn" {
  description = "ARN of the AWS ACM TLS certificate (required when enable_alb_tls = true)"
  type        = string
  default     = ""
}

variable "public_subnet_b_cidr" {
  description = "Second public subnet CIDR in another AZ (required for ALB when enable_alb_tls = true)"
  type        = string
  default     = "10.0.3.0/24"
}
