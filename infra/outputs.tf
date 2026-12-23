output "vpc_id" {
  description = "VPC identifier"
  value       = aws_vpc.main.id
}

output "app_instance_id" {
  description = "EC2 instance ID hosting Docker Compose"
  value       = aws_instance.app_host.id
}

output "app_public_ip" {
  description = "Public IP address of the PartyArcade host"
  value       = aws_instance.app_host.public_ip
}

output "cloudwatch_log_group_name" {
  description = "CloudWatch Log Group name for structured pino logs"
  value       = aws_cloudwatch_log_group.app_logs.name
}

output "ssm_connect_command" {
  description = "Command to connect securely without SSH keys via SSM Session Manager"
  value       = "aws ssm start-session --target ${aws_instance.app_host.id} --region ${var.aws_region}"
}

output "ssm_parameter_prefix" {
  description = "SSM Parameter Store prefix for runtime secrets & config"
  value       = "/${var.project_name}/${var.environment}/"
}

output "alb_dns_name" {
  description = "HTTPS ALB DNS name (when enable_alb_tls = true)"
  value       = var.enable_alb_tls ? aws_lb.app[0].dns_name : null
}
