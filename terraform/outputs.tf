# The first three are the variables that the deploy pipeline needs.

output "app_url" {
  value = "http://${aws_instance.app.public_ip}"
}

output "instance_id" {
  value = aws_instance.app.id
}

output "deploy_role_arn" {
  value = aws_iam_role.deploy.arn
}

output "log_group" {
  value = aws_cloudwatch_log_group.app.name
}
