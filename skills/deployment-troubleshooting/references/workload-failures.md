# Playbooks: Workload Failures

Start every playbook from the leaf node in `get_application_resource_tree` (usually a
Pod), then events (`get_resource_events`), then logs. Finish with the response format
from `argocd-fundamentals`.

---

## Degraded application

**Meaning:** at least one resource reports Degraded. The app is the worst of its children.

1. `get_application_resource_tree` → list every node whose health is not Healthy.
2. Follow `parentRefs` down to Pods. The Pod's `info` `Status Reason` routes you to the
   specific playbook below.
3. If no Pod is unhealthy: check Deployments for `ProgressDeadlineExceeded`, Jobs for
   failure, CRDs with a custom health check message, and Services or Ingresses waiting on
   a load balancer.
4. Compare live vs Git: if live == Git (Synced), the defect is in Git or in the environment
   (cloud, secrets, dependencies), not in Argo CD.

---

## Progressing (stuck)

**Meaning:** a rollout or provisioning has not completed. It is normal for minutes; it is
a problem when it stays past the Deployment `progressDeadlineSeconds` (default 600s).

| Evidence | Likely cause |
|---|---|
| New ReplicaSet Pods Pending | Scheduling (see Pending) |
| New Pods Running but not Ready | Readiness probe failing (see failed health checks) |
| Service `type: LoadBalancer` Progressing | Load balancer controller not provisioning (EKS: AWS Load Balancer Controller, subnets tags; see `eks-integration`) |
| Ingress Progressing | No ingress controller, or the controller cannot reconcile |
| PVC Pending | No default StorageClass, CSI driver missing, AZ mismatch (`WaitForFirstConsumer`) |
| Sync operation Running | Waiting on an earlier sync wave (see `gitops-operations` sync mechanics) |

---

## ImagePullBackOff / ErrImagePull

**Gather:** Pod events (`get_resource_events`), image from `get_resources` or
`status.summary.images`.

| Event message contains | Confirmed cause |
|---|---|
| `not found` / `manifest unknown` | Tag or digest does not exist in the registry |
| `unauthorized` / `no basic auth credentials` / `403` | Pull credentials missing or wrong (`imagePullSecrets`, ECR node role) |
| `i/o timeout` / `dial tcp` / `no such host` | Network path to registry (NAT, VPC endpoints, DNS, proxy) |
| `toomanyrequests` | Registry rate limit (Docker Hub) |
| `exec format error` (later, as CrashLoop) | Image architecture mismatch (arm64 vs amd64) |

ECR specifics (node IAM role, cross-account, VPC endpoints): see `eks-integration`.

**Remediate:** Fix the tag in Git (most common: CI never pushed, or a typo), fix pull
credentials, or fix network egress. **Risk:** Low for a tag fix. Existing healthy
ReplicaSets keep serving while the new one fails, so say whether traffic is affected
(check old ReplicaSet health).

---

## CrashLoopBackOff

**Gather:** Pod `info` (`Restart Count`), events (`BackOff`, `OOMKilled`), current container
logs (`get_application_workload_logs`, last 100 lines), container spec (`get_resources`:
command, args, env, envFrom, probes, resources).

| Evidence | Likely cause |
|---|---|
| Log shows a config or env error (`not set`, `missing`, `invalid`) | Missing ConfigMap or Secret key, wrong env |
| Last state `OOMKilled` / exit code 137 | Memory limit too low or a leak |
| Exit code 1 or 2 right after start, stack trace | Application bug or bad config. Correlate with the new image tag |
| Liveness probe failure events, then restarts | Liveness probe too aggressive (`initialDelaySeconds`), or the app hangs |
| `exec format error` | Wrong image architecture |
| `permission denied` | `securityContext` (`runAsNonRoot`, `readOnlyRootFilesystem`) vs image expectations |
| Logs empty | Crash before logging. Previous logs needed (`kubectl logs --previous`, outside MCP) |

**Limitation:** the MCP server returns only the current container's last 100 lines. If the
container has just restarted, the crash output may be gone. Say so and request
`--previous` logs.

**Remediate:** Fix config, limits or image in Git. Roll back (see `gitops-operations`) if a
recent release caused it. **Risk:** depends on whether old Pods still serve. State it.

---

## Pending Pods

**Gather:** Pod events (`FailedScheduling`), Pod spec (`requests`, `nodeSelector`,
`affinity`, `tolerations`, PVC references).

| `FailedScheduling` message | Cause |
|---|---|
| `Insufficient cpu` / `Insufficient memory` | Not enough allocatable capacity (see below) |
| `node(s) didn't match Pod's node affinity/selector` | Selector or affinity targets no existing nodes |
| `node(s) had untolerated taint` | Missing toleration (GPU, spot, system nodes) |
| `pod has unbound immediate PersistentVolumeClaims` | PVC not bound (StorageClass, CSI) |
| `volume node affinity conflict` | EBS volume in another AZ than the available nodes |
| `Too many pods` | Max pods per node reached (EKS: ENI/IP limits) |
| no event at all | Scheduler not seeing it yet, quota rejection at ReplicaSet level (check ReplicaSet events), or events expired |

---

## Insufficient cluster resources

**Confirmed only by** `FailedScheduling ... Insufficient <resource>`, `exceeded quota` events,
or `forbidden: exceeded quota` sync errors.

- **ResourceQuota:** the namespace quota is exhausted. Fix by raising the quota (platform
  team, Git) or lowering requests.
- **LimitRange:** default or max limits are rejecting Pods.
- **Node capacity:** the autoscaler (Cluster Autoscaler or Karpenter) did not add nodes. On
  EKS check node group max size, Karpenter NodePool limits, instance availability, and
  subnet IPs (see `eks-integration`). Node data is not visible to the MCP server.
- **Requests too high:** right-size the requests to measured usage.

**Risk:** Raising node group limits has cost impact. Lowering requests risks throttling
or OOM.

---

## Failed health checks (readiness/liveness/startup probes)

**Gather:** Pod events (`Unhealthy`, `Readiness probe failed: ...`,
`Liveness probe failed: ...`), probe definitions (`get_resources`), and logs.

| Evidence | Cause |
|---|---|
| `connection refused` | App not listening on the probed port or path yet; wrong `port` |
| `HTTP probe failed with statuscode: 404` | Wrong path |
| `HTTP 500/503` | App up but a dependency (DB, downstream) is failing. Check logs |
| `context deadline exceeded` | Probe `timeoutSeconds` too low, or app overloaded |
| Restarts only under load | Liveness probe coupled to dependencies. Make liveness shallow |
| Slow-starting app restarted before ready | Add `startupProbe` or raise `initialDelaySeconds` |

**Remediate:** Probe tuning in Git, or fix the dependency. **Risk:** Loosening probes can
send traffic to broken Pods. Explain that trade-off.
