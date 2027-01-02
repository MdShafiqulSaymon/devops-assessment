variable "environment" {
  description = "staging or production"
  type        = string
}

variable "region" {
  description = "AWS region"
  type        = string
  default     = "us-east-1"
}

variable "instance_type" {
  description = "EC2 instance type"
  type        = string
}

variable "log_level" {
  description = "Log level of the app"
  type        = string
}

variable "log_retention_days" {
  description = "How long CloudWatch keeps the container logs"
  type        = number
}

variable "image" {
  description = "Container image, without the tag"
  type        = string
  default     = "ghcr.io/mdshafiqulsaymon/devops-assessment"
}

variable "image_tag" {
  description = "Version that a new server starts with. The pipeline deploys later versions."
  type        = string
}

variable "github_repository" {
  description = "Repository whose main branch may deploy"
  type        = string
  default     = "MdShafiqulSaymon/devops-assessment"
}
