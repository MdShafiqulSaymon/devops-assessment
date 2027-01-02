#!/usr/bin/env bash
#
# Starts the given version of the app on the EC2 server, using Systems Manager.
# Usage: INSTANCE_ID=i-123 deploy.sh IMAGE_TAG

set -euo pipefail

command_id=$(aws ssm send-command \
  --instance-ids "$INSTANCE_ID" \
  --document-name AWS-RunShellScript \
  --parameters "commands=/usr/local/bin/run-app $1" \
  --query Command.CommandId --output text)

# Fails when the command fails on the server.
aws ssm wait command-executed --command-id "$command_id" --instance-id "$INSTANCE_ID"
echo "Started version $1"
