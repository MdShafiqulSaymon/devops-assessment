locals {
  name = "devops-assessment-${var.environment}"
}

data "aws_vpc" "default" {
  default = true
}

# The newest Amazon Linux 2023
data "aws_ssm_parameter" "ami" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/${local.name}/app"
  retention_in_days = var.log_retention_days
}

# HTTP in, HTTPS out. There is no SSH port: Systems Manager is used instead.
resource "aws_security_group" "app" {
  name   = local.name
  vpc_id = data.aws_vpc.default.id

  ingress {
    description = "App"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "Image registry, packages and AWS services"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "app" {
  ami                         = data.aws_ssm_parameter.ami.insecure_value
  instance_type               = var.instance_type
  iam_instance_profile        = aws_iam_instance_profile.app.name
  vpc_security_group_ids      = [aws_security_group.app.id]
  associate_public_ip_address = true

  user_data = templatefile("${path.module}/user_data.sh.tftpl", {
    image       = var.image
    image_tag   = var.image_tag
    environment = var.environment
    log_level   = var.log_level
    log_group   = aws_cloudwatch_log_group.app.name
    region      = var.region
  })
  # The script only runs on the first start, so a change needs a new server.
  user_data_replace_on_change = true

  metadata_options {
    http_tokens = "required" # IMDSv2
  }

  root_block_device {
    encrypted = true
  }

  tags = {
    Name = local.name
  }

  # The app writes logs as soon as it starts.
  depends_on = [aws_iam_role_policy.logs]

  lifecycle {
    # A new Amazon Linux release must not replace the running server.
    ignore_changes = [ami]
  }
}
