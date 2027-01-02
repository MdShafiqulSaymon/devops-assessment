#!/bin/bash
# Runs on the first start of the server. Terraform fills in the values.
set -euo pipefail

dnf install -y docker
systemctl enable --now docker

# Starts the given version of the app. The deploy pipeline uses it too.
cat > /usr/local/bin/run-app <<'SCRIPT'
#!/bin/bash
# Usage: run-app IMAGE_TAG
set -euo pipefail

# Pull first, so a wrong tag does not stop the running app.
docker pull "${image}:$1"

# The app gets 30 seconds to finish running requests.
docker stop --time 30 app || true
docker rm app || true

docker run --detach --name app \
  --restart unless-stopped \
  --stop-timeout 30 \
  --publish 80:8080 \
  --env ENVIRONMENT=${environment} \
  --env LOG_LEVEL=${log_level} \
  --memory 256m \
  --read-only \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --log-driver awslogs \
  --log-opt awslogs-region=${region} \
  --log-opt awslogs-group=${log_group} \
  "${image}:$1"
SCRIPT
chmod +x /usr/local/bin/run-app

run-app "${image_tag}"
