# ==============================================================================
# Optional Production ALB with HTTPS/TLS 1.3 Termination & HTTP->HTTPS Redirect
# ------------------------------------------------------------------------------
# Set enable_alb_tls = true, acm_certificate_arn, and a second subnet ID
# (var.public_subnet_b_cidr) in terraform.tfvars for managed AWS TLS termination.
# ==============================================================================

resource "aws_subnet" "public_b" {
  count                   = var.enable_alb_tls ? 1 : 0
  vpc_id                  = aws_vpc.main.id
  cidr_block              = var.public_subnet_b_cidr
  availability_zone       = data.aws_availability_zones.available.names[1]
  map_public_ip_on_launch = true

  tags = {
    Name = "${var.project_name}-${var.environment}-public-subnet-b"
    Tier = "public"
  }
}

resource "aws_route_table_association" "public_b" {
  count          = var.enable_alb_tls ? 1 : 0
  subnet_id      = aws_subnet.public_b[0].id
  route_table_id = aws_route_table.public.id
}

resource "aws_security_group" "alb_sg" {
  count       = var.enable_alb_tls ? 1 : 0
  name        = "${var.project_name}-${var.environment}-alb-sg"
  description = "Public HTTPS/HTTP ingress for Application Load Balancer"
  vpc_id      = aws_vpc.main.id

  ingress {
    description = "HTTP (redirected to HTTPS)"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS (TLS 1.3)"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description     = "Forward HTTP traffic to app tier"
    from_port       = 80
    to_port         = 80
    protocol        = "tcp"
    security_groups = [aws_security_group.app_sg.id]
  }
}

resource "aws_security_group_rule" "app_http_from_alb" {
  count                    = var.enable_alb_tls ? 1 : 0
  type                     = "ingress"
  description              = "Allow HTTP strictly from ALB security group when ALB TLS is enabled"
  from_port                = 80
  to_port                  = 80
  protocol                 = "tcp"
  source_security_group_id = aws_security_group.alb_sg[0].id
  security_group_id        = aws_security_group.app_sg.id
}

resource "aws_lb" "app" {
  count                      = var.enable_alb_tls ? 1 : 0
  name                       = "${var.project_name}-${var.environment}-alb"
  load_balancer_type         = "application"
  internal                   = false
  security_groups            = [aws_security_group.alb_sg[0].id]
  subnets                    = [aws_subnet.public.id, aws_subnet.public_b[0].id]
  drop_invalid_header_fields = true
  enable_deletion_protection = var.environment == "prod"
}

resource "aws_lb_target_group" "app" {
  count    = var.enable_alb_tls ? 1 : 0
  name     = "${var.project_name}-${var.environment}-tg"
  port     = 80
  protocol = "HTTP"
  vpc_id   = aws_vpc.main.id

  health_check {
    path                = "/health"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
    matcher             = "200"
  }

  stickiness {
    enabled = true
    type    = "lb_cookie"
  }
}

resource "aws_lb_target_group_attachment" "app" {
  count            = var.enable_alb_tls ? 1 : 0
  target_group_arn = aws_lb_target_group.app[0].arn
  target_id        = aws_instance.app_host.id
  port             = 80
}

resource "aws_lb_listener" "http_redirect" {
  count             = var.enable_alb_tls ? 1 : 0
  load_balancer_arn = aws_lb.app[0].arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  count             = var.enable_alb_tls ? 1 : 0
  load_balancer_arn = aws_lb.app[0].arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09"
  certificate_arn   = var.acm_certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.app[0].arn
  }
}
