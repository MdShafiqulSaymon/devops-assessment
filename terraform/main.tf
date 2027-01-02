locals {
  name = "devops-assessment-${var.environment}"
}

data "aws_vpc" "default" {
  default = true
}

data "aws_ecr_repository" "app" {
  name = "devops-assessment"
}

# The newest Amazon Linux 2023.
data "aws_ssm_parameter" "ami" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

# Logs

resource "aws_cloudwatch_log_group" "app" {
  name              = "/${local.name}/app"
  retention_in_days = var.log_retention_days
}

# Network: HTTP in, HTTPS out. No SSH, because Systems Manager gives access without an open port.

resource "aws_security_group" "app" {
  name        = local.name
  description = "HTTP from the internet, HTTPS to AWS"
  vpc_id      = data.aws_vpc.default.id
}

resource "aws_vpc_security_group_ingress_rule" "http" {
  security_group_id = aws_security_group.app.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 80
  to_port           = 80
}

# Needed for ECR, CloudWatch, Systems Manager and package downloads.
resource "aws_vpc_security_group_egress_rule" "https" {
  security_group_id = aws_security_group.app.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

# Permissions of the instance

resource "aws_iam_role" "app" {
  name = local.name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ec2.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "app" {
  name = "pull-image-and-write-logs"
  role = aws_iam_role.app.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "ecr:GetAuthorizationToken"
        Resource = "*" # AWS does not support a narrower resource here
      },
      {
        Effect   = "Allow"
        Action   = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"]
        Resource = data.aws_ecr_repository.app.arn
      },
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.app.arn}:*"
      },
    ]
  })
}

# Lets Systems Manager run the deploy command on the instance.
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.app.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "app" {
  name = local.name
  role = aws_iam_role.app.name
}

# Server

resource "aws_instance" "app" {
  ami                         = data.aws_ssm_parameter.ami.insecure_value
  instance_type               = var.instance_type
  iam_instance_profile        = aws_iam_instance_profile.app.name
  vpc_security_group_ids      = [aws_security_group.app.id]
  associate_public_ip_address = true

  user_data = templatefile("${path.module}/user_data.sh", {
    repository_url = data.aws_ecr_repository.app.repository_url
    region         = var.region
    environment    = var.environment
    log_level      = var.log_level
    log_group      = aws_cloudwatch_log_group.app.name
    image_tag      = var.image_tag
  })
  # User data only runs on the first start, so a change needs a new instance.
  user_data_replace_on_change = true

  metadata_options {
    http_tokens = "required" # IMDSv2
    # One network hop: the container cannot reach the permissions of the instance.
    http_put_response_hop_limit = 1
  }

  root_block_device {
    encrypted = true
  }

  # The deploy pipeline finds the instance by this name.
  tags = { Name = local.name }

  lifecycle {
    # A newer Amazon Linux must not replace a running server by surprise.
    ignore_changes = [ami]
  }

  # The container needs these as soon as the instance starts.
  depends_on = [
    aws_iam_role_policy.app,
    aws_vpc_security_group_egress_rule.https,
  ]
}
