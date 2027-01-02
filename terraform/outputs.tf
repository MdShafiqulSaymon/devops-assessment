output "url" {
  value = "http://${aws_instance.app.public_ip}"
}

output "instance_id" {
  value = aws_instance.app.id
}

output "log_group" {
  value = aws_cloudwatch_log_group.app.name
}
