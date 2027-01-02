terraform {
  required_version = ">= 1.11"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }

  # The bucket name is given to "terraform init". See the README.
  # Each workspace (staging, production) keeps its own state in the bucket.
  backend "s3" {
    key          = "app.tfstate"
    region       = "us-east-1"
    encrypt      = true
    use_lockfile = true # only one apply at a time
  }
}

provider "aws" {
  region = var.region
}
