# Created once per AWS account and shared by staging and production.
# Its own state stays on this computer, because the state bucket does not exist yet.

terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
}

provider "aws" {
  region = "us-east-1"
  default_tags {
    tags = { Project = "devops-assessment" }
  }
}

data "aws_caller_identity" "current" {}

# Terraform state

resource "aws_s3_bucket" "state" {
  # Bucket names are unique across all AWS accounts, so include the account ID.
  bucket = "devops-assessment-tfstate-${data.aws_caller_identity.current.account_id}"
  # Lets "terraform destroy" clean up after testing. Remove this for real use.
  force_destroy = true
}

# Keeps old versions, so a damaged state can be restored.
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Container images

resource "aws_ecr_repository" "app" {
  name = "devops-assessment"
  # A tag always means the same image, so a rollback gets exactly the old version.
  image_tag_mutability = "IMMUTABLE"
  force_delete         = true
}

output "state_bucket" {
  value = aws_s3_bucket.state.bucket
}

output "ecr_repository_url" {
  value = aws_ecr_repository.app.repository_url
}
