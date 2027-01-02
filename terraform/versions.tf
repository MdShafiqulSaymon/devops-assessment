terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  # The bucket is given to "terraform init", because its name contains the account ID.
  # Each workspace (staging, production) has its own state in it.
  backend "s3" {
    key          = "app.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true # only one apply at a time
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      Project     = "devops-assessment"
      Environment = var.environment
    }
  }
}
