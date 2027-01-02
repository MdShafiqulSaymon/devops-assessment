# DevOps Assessment

A small Node.js (Express) web service, with everything needed to build, deploy, run and
monitor it.

- [Architecture](#architecture)
- [Run it locally](#run-it-locally)
- [Tests](#tests)
- [Monitoring](#monitoring)
- [Health script](#health-script)
- [CI/CD](#cicd)
- [Terraform (AWS)](#terraform-aws)
- [Kubernetes](#kubernetes)
- [Design decisions](#design-decisions)
- [Deployment and rollback strategy](#deployment-and-rollback-strategy)
- [Security considerations](#security-considerations)
- [Monthly AWS cost](#monthly-aws-cost)
- [What I would improve with more time](#what-i-would-improve-with-more-time)
- [Use of AI tools](#use-of-ai-tools)

## Status

| Part | Status |
|---|---|
| App, Docker, monitoring, Kubernetes, health script | Done and tested locally |
| Pull request checks, image build and push | Running on GitHub Actions |
| Terraform and deploy to EC2 | Written, **not run on a real AWS account** because I do not have one yet. Checked with `terraform validate`, a plan against a mocked AWS provider, and the deploy steps against local containers |

## Architecture

From a commit to the server:

```mermaid
flowchart LR
  commit[Pull request] --> ci["CI: lint, test,<br>build, Trivy scan"]
  ci --> main[Merge to main]
  main --> build["Build image<br>amd64 + arm64"]
  build --> ghcr[(GHCR registry)]
  build --> deploy["Deploy with<br>Systems Manager"]
  deploy --> ec2["EC2 server<br>(Terraform)"]
  ghcr --> ec2
  ec2 --> logs[CloudWatch Logs]
  deploy --> smoke{"Smoke test<br>/health"}
  smoke -- fails --> rollback[Previous version]
  rollback --> ec2
```

Kubernetes:

```mermaid
flowchart LR
  user[Browser] --> ingress["Ingress<br>(Contour)"] --> service[Service]
  service --> pod1[App pod]
  service --> pod2[App pod]
  config["ConfigMap<br>Secret"] --> pod1 & pod2
  metrics[metrics-server] --> hpa["HPA<br>2 to 5 pods"] --> deployment[Deployment]
  deployment --> pod1 & pod2
```

Monitoring:

```mermaid
flowchart LR
  app["App<br>/metrics"] --> prometheus[(Prometheus)]
  host[Host] --> node[Node Exporter] --> prometheus
  containers[Containers] --> cadvisor[cAdvisor] --> prometheus
  containers -- "logs (stdout)" --> alloy[Alloy] --> loki[(Loki)]
  prometheus --> grafana[Grafana]
  loki --> grafana
  rules[Alert rules] --> prometheus
```

## Run it locally

Needed: Linux and Docker with Compose v2. The monitoring stack was tested with Docker 29.

App only:

```bash
docker compose up --build -d
curl http://localhost:8080/
curl http://localhost:8080/health
curl http://localhost:8080/metrics
```

App and monitoring:

```bash
cp .env.example .env      # then set GRAFANA_ADMIN_PASSWORD in it
docker compose -f docker-compose.yml -f docker-compose.monitoring.yml up --build -d
```

Open http://localhost:3000 and log in as `admin` with your password. The dashboards are
under **Dashboards**, the alerts under **Alerting**.

Stop it with the same `-f` options and `down`. Add `-v` to also delete the stored data.

### Settings

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `8080` | Port of the app |
| `LOG_LEVEL` | `INFO` | `DEBUG`, `INFO`, `WARNING` or `ERROR` |
| `ENVIRONMENT` | `local` | Name shown in the start log |
| `APP_VERSION` | set in the image | Version shown by `/` |
| `DEBUG_ROUTES` | `false` | `true` adds `/debug/error`, which always fails, to try the dashboards |

### Image size

**63.5 MB** compressed, which is what a server downloads. It uses 259 MB on disk. Most of it
is Node.js itself.

## Tests

Needed: Node.js 26.

```bash
npm ci
npm run lint
npm test        # also shows the coverage, and fails below 80%
```

## Monitoring

| Tool | Job |
|---|---|
| Prometheus | Collects metrics every 15 seconds and keeps them for 15 days or 2 GB |
| Node Exporter | Metrics of the host |
| cAdvisor | Metrics of each container |
| Alloy | Finds all containers and sends their logs to Loki |
| Loki | Keeps the logs for 7 days |
| Grafana | Shows everything. The only one that can be reached from the host |

Data sources, dashboards and alerts are files in `monitoring/`, and are loaded at start.

**Application**
![Application dashboard](docs/images/application.png)

**Host**
![Host dashboard](docs/images/host.png)

**Containers**
![Containers dashboard](docs/images/containers.png)

### An error spike appears on the Application dashboard. How do you find the cause?

To try this yourself: `for i in $(seq 100); do curl -s localhost:8080/debug/error; done`

1. **Error rate** shows when it started and how large it is. **Request rate by status** shows
   if there is also more traffic than normal.
2. Select the time of the spike in the graph. All panels, also the logs, now show that time.
3. **App logs** shows which path fails. Set the log level to `error` and open an entry. The
   `unhandled error` entry has the stack trace, with the file and line.
4. To see one path only, use this in Explore with Loki:
   `{service="app", level="error"} | path="/debug/error"`
5. If the code is not the cause, look at the **Containers** dashboard for the same time: is
   the app close to its memory limit, or did it restart? Then **Host**: is the CPU busy or the
   disk full?
6. If it started with a new version, roll back first and search for the cause after that.

### Alerts

| Alert | Condition | For | Why |
|---|---|---|---|
| AppDown | Prometheus cannot reach the app | 1 min | No user can use the app. A restart takes seconds, so it does not alert |
| HighErrorRate | More than 5% of requests fail | 5 min | 1 of 20 requests is a clear problem. Five minutes skips short bursts. Needs at least 0.1 requests per second, so one failure at night does not alert |
| HostDiskUsageHigh | A disk is over 80% full | 10 min | 20% free leaves time to act. Temporary files may disappear again |
| ContainerMemoryNearLimit | Over 90% of the memory limit | 5 min | At 100% the container is killed. Short peaks are normal |

They are visible in Grafana, and are not sent to anyone yet.

### Log labels

Loki creates a separate stream for each combination of label values, so many values make it
slow. Only `service` and `level` are labels, because they have few values. The path, route,
method, status and duration are structured metadata: you can filter on them, but they do
not create streams.

### Access to the host

| Container | Gets | Why |
|---|---|---|
| Node Exporter | `/proc/stat`, `/proc/meminfo`, network and mount list of `/proc/1`, `/sys` | CPU, memory, network and disk metrics |
| Node Exporter | `/` read-only | Free space of each disk |
| cAdvisor | `/`, `/sys`, `/var/lib/docker` read-only | CPU and memory of each container |
| cAdvisor | Docker and containerd sockets | Names and limits of the containers |
| Alloy | Docker socket | Finds containers and reads their logs |

None of them runs as privileged, and all Linux capabilities are removed. The sockets are
the largest risk: with one, a container can control Docker, and a read-only mount does not
prevent that. So these containers are only on an internal network without internet access,
and have no open ports.

## Health script

```bash
scripts/system_health.sh                       # text
scripts/system_health.sh --json                # JSON
scripts/system_health.sh --disk 70 --cpu 80 --mem 75
scripts/system_health.sh --help
```

It adds each result to `health_log.txt`. At 1 MB the file is renamed, and 5 old files are kept.

| Exit code | Meaning |
|---|---|
| 0 | Healthy |
| 1 | Warning: over a threshold (CPU 90%, memory 85%, disk 80%) |
| 2 | Critical: over 95% |
| 3 | Wrong option |

To run it every 5 minutes on a server with systemd:

```bash
sudo cp scripts/system_health.sh /usr/local/bin/
sudo cp scripts/systemd/system-health.* /etc/systemd/system/
sudo systemctl enable --now system-health.timer
```

The log is then in `/var/log/system-health/`.

## CI/CD

**On every pull request** (`pull-request.yml`): ESLint, tests with coverage, hadolint,
shellcheck, image build, and a Trivy scan that fails on CRITICAL vulnerabilities.

**On every push to main** (`main.yml`):

1. Build for `linux/amd64` and `linux/arm64`, with layer caching.
2. Push to GHCR with two tags: a semantic version (`0.1.<run number>`) and the commit SHA.
3. Deploy the new version to EC2 with Systems Manager.
4. Smoke test: `/health` must answer, and `/` must show the new version.
5. If anything fails, start the previous version again. The run stays red.

### Secrets and variables

No secrets have to be created. GHCR uses the token that GitHub gives to each run, and AWS
uses OIDC instead of access keys.

The deploy needs three variables (**Settings → Secrets and variables → Actions →
Variables**). Without them, the deploy job is skipped.

| Variable | Value |
|---|---|
| `INSTANCE_ID` | `terraform output -raw instance_id` |
| `APP_URL` | `terraform output -raw app_url` |
| `DEPLOY_ROLE_ARN` | `terraform output -raw deploy_role_arn` |

## Terraform (AWS)

It creates one EC2 server in the default VPC, its firewall, its permissions and a log group.
On the first start, the server installs Docker and runs the app.

Needed: Terraform 1.11 or newer, and the AWS CLI, logged in with `aws login`.

Once per AWS account, create the bucket for the state, and allow GitHub to log in:

```bash
BUCKET=devops-assessment-tfstate-$(aws sts get-caller-identity --query Account --output text)
aws s3api create-bucket --bucket "$BUCKET" --region us-east-1
aws s3api put-bucket-versioning --bucket "$BUCKET" --versioning-configuration Status=Enabled
aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com
```

Then create the staging server. Use an image version that exists in GHCR:

```bash
cd terraform
terraform init -backend-config="bucket=$BUCKET"
terraform workspace select -or-create staging
terraform plan -var-file=staging.tfvars -var image_tag=0.1.1
terraform apply -var-file=staging.tfvars -var image_tag=0.1.1
```

For production, use the workspace `production` and `production.tfvars`. Each workspace has
its own state, so the two do not affect each other.

Remove the server with `terraform destroy` and the same `-var-file` and `-var`.

## Kubernetes

The manifests are in `k8s/` and run on a local [kind](https://kind.sigs.k8s.io/) cluster.
Needed: Docker, kind 0.33 and kubectl 1.37 or newer.

### Run it

```bash
# 1. Two versions of the image, to show an update later
docker build --build-arg VERSION=0.1.0 -t devops-assessment:0.1.0 .
docker build --build-arg VERSION=0.2.0 -t devops-assessment:0.2.0 .

# 2. Cluster, ingress controller (Contour) and metrics-server (needed by the HPA)
kind create cluster --config k8s/kind.yaml
kind load docker-image devops-assessment:0.1.0 devops-assessment:0.2.0 --name devops-assessment
kubectl apply -f https://raw.githubusercontent.com/projectcontour/contour/v1.34.0/examples/render/contour.yaml
kubectl apply -k k8s/metrics-server
kubectl -n projectcontour rollout status daemonset/envoy
kubectl -n kube-system rollout status deployment/metrics-server

# 3. Secret (random, never written to a file), then the app
kubectl apply -f k8s/app/namespace.yaml
kubectl create secret generic app-secret --namespace devops-assessment \
  --from-literal=API_TOKEN="$(openssl rand -hex 32)"
kubectl apply -k k8s/app
kubectl -n devops-assessment rollout status deployment/app

curl http://app.localhost:8081/health
```

Remove everything with `kind delete cluster --name devops-assessment`.

### Configuration and secrets

- Normal settings are in a ConfigMap that Kustomize generates. Its name contains a
  hash of the content, so changing a value starts a rolling update.
- The Secret is created by hand, and the pods do not start without it. Only
  `secret.example.yaml`, with a placeholder, is committed. The app has no feature
  that needs a secret yet, so `API_TOKEN` only shows how one reaches the container.
- The Ingress exposes only `/` and `/health`. `/metrics` stays inside the cluster.

### Rolling update and rollback without downtime

Both were run while a client sent about 75 requests per second through the Ingress.
Output is shortened.

```console
$ kubectl -n devops-assessment set image deployment/app app=devops-assessment:0.2.0
deployment.apps/app image updated
$ kubectl -n devops-assessment rollout status deployment/app
Waiting for deployment "app" rollout to finish: 1 out of 2 new replicas have been updated...
Waiting for deployment "app" rollout to finish: 1 old replicas are pending termination...
deployment "app" successfully rolled out
$ curl http://app.localhost:8081/
{"message":"Hello from DevOps Task!","status":"running","version":"0.2.0"}

$ kubectl -n devops-assessment rollout undo deployment/app
deployment.apps/app rolled back
$ kubectl -n devops-assessment rollout status deployment/app
deployment "app" successfully rolled out
$ curl http://app.localhost:8081/
{"message":"Hello from DevOps Task!","status":"running","version":"0.1.0"}
$ kubectl -n devops-assessment rollout history deployment/app
REVISION  CHANGE-CAUSE
2         <none>
3         <none>
5         <none>
6         <none>
8         <none>
9         <none>
```

Result seen by the client:

```text
total 3721
  3200 200 version 0.1.0
   521 200 version 0.2.0
```

No request failed. Three settings make this work:

- `maxUnavailable: 0` starts a new pod before an old one stops.
- The readiness probe keeps traffic away from a pod until `/health` answers.
- `preStop` waits 5 seconds, so the ingress controller stops sending traffic to a pod
  before the app shuts down. The app then finishes the requests it already has.

`rollout undo` is the fast fix. It does not change the files, so the image tag in
`k8s/app/kustomization.yaml` must be set back too, or the next `kubectl apply`
installs the bad version again.

### Autoscaling

The HPA keeps average CPU near 70% of the request (100m), with 2 to 5 pods. Under load:

```console
$ kubectl -n devops-assessment get hpa app
NAME   REFERENCE        TARGETS         MINPODS   MAXPODS   REPLICAS
app    Deployment/app   cpu: 425%/70%   2         5         3
$ kubectl -n devops-assessment describe hpa app
Normal  SuccessfulRescale  New size: 3; reason: cpu resource utilization (percentage of request) above target
Normal  SuccessfulRescale  New size: 5; reason: cpu resource utilization (percentage of request) above target
```

### What would change on Amazon EKS

| Topic | Here | On EKS |
|---|---|---|
| Ingress | Contour on a port of the laptop | AWS Load Balancer Controller, which creates an ALB, with a TLS certificate from ACM |
| Secrets | Created by hand | AWS Secrets Manager, copied into the cluster by External Secrets Operator |
| Image | Loaded with `kind load` | Pulled from ECR or GHCR, as now |
| Nodes | One container | At least two Availability Zones, with pods spread across them. Karpenter or Cluster Autoscaler adds nodes when the HPA creates pods that do not fit |
| AWS access | None | IRSA: a Kubernetes service account is linked to an IAM role, so each app gets only its own permissions and no static keys |
| metrics-server | `--kubelet-insecure-tls` | Installed as an EKS add-on, without that flag |

## Design decisions

| Decision | Why | Downside |
|---|---|---|
| Distroless image, not Alpine | No shell or package manager, so less to attack. It uses glibc, like the official Node.js builds | No shell in the container for debugging |
| EC2, not ECS or EKS | The task asks for EC2. It is cheap and simple for one container | One server, and a few seconds of downtime per deploy |
| GHCR, not ECR | Comes with GitHub and needs no keys. The image holds no secrets, so it can be public and the server needs no login | Depends on a service outside AWS |
| Tags: `0.1.<run number>` and commit SHA | Every release has its own version, and the SHA shows the exact code. `latest` is not used, because it does not say what is running | The version does not show if a change is large or small |
| Systems Manager, not SSH | No open port and no SSH keys | Works only on AWS |
| Secrets: none in the repository | Grafana reads its password from `.env`, which git ignores. In Kubernetes the Secret is created by hand | By hand does not fit many secrets. See the EKS table |
| Log labels: only `service` and `level` | Few values, so Loki stays fast | The path is a filter, not a label |
| Contour, not ingress-nginx | ingress-nginx is archived and gets no more fixes | Less well known |

## Deployment and rollback strategy

1. Every change goes through a pull request with checks before it is merged to `main`.
2. The image is built once, and its version never changes afterwards.
3. The pipeline remembers the running version, and then starts the new one. The image is
   pulled before the old container stops, so a missing image does no harm.
4. The smoke test checks `/health` and the version.
5. If it fails, the previous version is started and checked again.

To roll back by hand, start any earlier version:

```bash
INSTANCE_ID=i-... scripts/deploy.sh 0.1.5
```

On EC2 the app is down for a few seconds while the container is replaced. On Kubernetes there
is no downtime, and `kubectl rollout undo` goes back.

## Security considerations

- **Secrets:** none in the code or the image. GitHub logs in to AWS with OIDC and gets
  temporary credentials.
- **Image scanning:** Trivy stops a pull request with a CRITICAL vulnerability. Base images
  are pinned by digest, and GitHub Actions by commit SHA.
- **Container:** runs as a non-root user with a read-only filesystem and no Linux
  capabilities.
- **IAM:** the server can only write to its own log group and be managed by Systems Manager.
  The deploy role can only run a shell command on this one server, and only the `main`
  branch can use it. That command runs as root, so whoever can push to
  `main` controls the server.
- **Network:** only port 80 of the server is open. Locally, only the app and Grafana have
  ports, and only on `127.0.0.1`.
- **Known gaps:** there is no HTTPS, on EC2 `/metrics` can be read by anyone, and GitHub
  does not enforce the checks yet, because branch protection is not enabled.

## Monthly AWS cost

Rough on-demand prices for `us-east-1`, without Free Tier. Check them with the
[AWS Pricing Calculator](https://calculator.aws/).

| Item | USD per month |
|---|---|
| EC2 `t3.small` | 15 |
| Public IPv4 address | 4 |
| 8 GB disk | 1 |
| CloudWatch Logs, 2 GB | 1 |
| S3 for the Terraform state | under 1 |
| **Total** | **about 21** |

A safer production setup with a second server and a load balancer with HTTPS would be about
60 USD.

## What I would improve with more time

- Run the Terraform code and the deploy on a real AWS account.
- Branch protection for `main`, so that nothing is merged with a failed check.
- HTTPS and a load balancer with two servers, for deploys without downtime.
- Send alerts to Slack with Alertmanager.
- Sign the image and publish its list of packages (SBOM).
- Update dependencies and base images automatically, and scan the released image every day.

## Use of AI tools

Yes. I decided what to build and how to approach it: a Node.js service, Kubernetes on a local
cluster, work in small steps with pull requests, and a simple solution with only what the
task asks for.

I took help from an AI coding assistant to implement it. It suggested design options, which I
approved or changed, wrote most of the code, configuration and documentation, ran the tests,
and explained the tools to me.
