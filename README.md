# DevOps Assessment

A small Node.js (Express) web service taken from source code to a deployed,
monitored and documented state.

Work in progress: setup instructions are added as each part lands.

## Kubernetes (local cluster)

The manifests are in `k8s/` and run on [kind](https://kind.sigs.k8s.io/).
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
| Image | Loaded with `kind load` | Pulled from ECR, using permissions of the node role |
| Nodes | One container | At least two Availability Zones, with pods spread across them. Karpenter or Cluster Autoscaler adds nodes when the HPA creates pods that do not fit |
| AWS access | None | IRSA: a Kubernetes service account is linked to an IAM role, so each app gets only its own permissions and no static keys |
| metrics-server | `--kubelet-insecure-tls` | Installed as an EKS add-on, without that flag |
