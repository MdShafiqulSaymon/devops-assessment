variable "environment" {
  description = "staging or production. Must match the Terraform workspace."
  type        = string

  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "Use staging or production."
  }
  validation {
    # Stops production settings from being applied to the staging state.
    condition     = var.environment == terraform.workspace
    error_message = "Wrong workspace. Run: terraform workspace select -or-create ${var.environment}"
  }
}

variable "region" {
  description = "AWS region."
  type        = string
  default     = "us-east-1"
}

variable "instance_type" {
  description = "EC2 instance type."
  type        = string
}

variable "log_level" {
  description = "Log level of the app."
  type        = string
}

variable "log_retention_days" {
  description = "How long CloudWatch keeps the container logs."
  type        = number
}

variable "image_tag" {
  description = "Image that a new instance starts with. Later versions come from the deploy pipeline."
  type        = string
  default     = "0.1.0"
}
