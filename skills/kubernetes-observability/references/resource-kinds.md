# Kubernetes Resource Kinds: What to Read

| Kind | Key fields (live manifest) | Healthy when | Common failure signals |
|---|---|---|---|
| **Deployment** | `spec.replicas`, `spec.strategy`, `spec.template.spec.containers[].image/resources/probes`, `status.conditions` (`Available`, `Progressing`), `status.updatedReplicas/availableReplicas/unavailableReplicas` | `updatedReplicas == availableReplicas == replicas`, observedGeneration current | `ProgressDeadlineExceeded`, `unavailableReplicas > 0`, `ReplicaFailure` (quota, admission) |
| **ReplicaSet** | `metadata.ownerReferences`, `status.readyReplicas`, events | ready == desired | `FailedCreate` events: quota, PSA, webhook denials surface **here**, not on Pods |
| **StatefulSet** | `spec.serviceName`, `spec.volumeClaimTemplates`, `spec.updateStrategy`, `status.currentRevision/updateRevision`, `status.readyReplicas` | ready == replicas, current == update revision | Ordered rollout blocked by one unhealthy Pod; PVCs Pending (AZ binding) |
| **DaemonSet** | `status.desiredNumberScheduled/numberReady/numberUnavailable`, tolerations, nodeSelector | numberReady == desired | Taints not tolerated; resource pressure on some nodes |
| **Pod** | `status.phase`, `status.containerStatuses[].state/lastState` (reason, exitCode), `restartCount`, `status.conditions` (`PodScheduled`, `Ready`) | Running and Ready | `Pending` (scheduling), `waiting.reason` = `ImagePullBackOff`/`CrashLoopBackOff`/`CreateContainerConfigError` (missing ConfigMap/Secret key), `terminated.reason: OOMKilled` |
| **Service** | `spec.type`, `spec.selector`, `spec.ports[].targetPort`; LB: `status.loadBalancer.ingress` | ClusterIP: always; LoadBalancer: has ingress | Selector matches no Pods (no endpoints → 503s); LB never provisioned |
| **Ingress** | `spec.ingressClassName`, rules, TLS secret name, annotations, `status.loadBalancer` | address populated | Wrong/missing ingressClass; controller errors (in controller logs, not Ingress events) |
| **ConfigMap** | `data` keys | n/a (no health) | Key referenced by Pod missing → `CreateContainerConfigError`; changes don't restart Pods unless checksum annotation/hash suffix used |
| **Secret** | key **names** only (values masked) | n/a | Missing key → `CreateContainerConfigError`; created out-of-band (External Secrets, Sealed Secrets) → check that controller's resource status |
| **PersistentVolumeClaim** | `spec.storageClassName`, `spec.resources.requests.storage`, `status.phase` | `Bound` | `Pending`: no default StorageClass, CSI driver missing, `WaitForFirstConsumer` pending scheduling, AZ conflict |
| **Namespace** | `status.phase`, labels (PSA `pod-security.kubernetes.io/*`) | `Active` | `Terminating` stuck on finalizers; PSA labels rejecting Pods |
| **ResourceQuota** | `spec.hard` vs `status.used` | used < hard | Pods/ReplicaSets `FailedCreate: exceeded quota` |
| **LimitRange** | `spec.limits[]` defaults/max | n/a | Pods rejected for exceeding max, or defaulted to tiny limits (OOM) |
| **HorizontalPodAutoscaler** | `spec.min/maxReplicas`, `status.currentReplicas/desiredReplicas`, conditions | `AbleToScale`, `ScalingActive` true | Fights `spec.replicas` in Git → permanent OutOfSync unless ignored |
| **Role / RoleBinding / ClusterRole / ClusterRoleBinding / ServiceAccount** | `rules[]`, `subjects[]`, `roleRef` | n/a | App logs show `forbidden: User "system:serviceaccount:<ns>:<sa>" cannot ...` → missing rule; Argo CD sync `is forbidden` → Argo CD's own cluster RBAC |
| **Job / CronJob** | `status.succeeded/failed`, `spec.backoffLimit`, CronJob `spec.suspend`, `status.lastScheduleTime` | Job complete; CronJob not suspended | Hook Jobs failing block syncs; immutable `spec.template` on re-apply |

## Event reasons cheat sheet

| Reason | Object | Meaning |
|---|---|---|
| `FailedScheduling` | Pod | Scheduler could not place the Pod (message says why) |
| `Failed` + `ErrImagePull`, `BackOff` (pulling) | Pod | Image pull problem |
| `BackOff` (restarting) | Pod | CrashLoopBackOff |
| `Unhealthy` | Pod | Probe failures |
| `OOMKilling` / `OOMKilled` (status) | Node / Pod | Memory limit exceeded |
| `FailedMount` / `FailedAttachVolume` | Pod | Volume, Secret or ConfigMap mount failure; EBS attach (AZ, IAM for CSI) |
| `FailedCreate` | ReplicaSet / Job / StatefulSet | Quota, admission webhook, PSA, or SA missing |
| `FailedCreatePodSandBox` | Pod | CNI failure (EKS: VPC CNI IP exhaustion) |
| `ProvisioningFailed` | PVC | StorageClass / CSI driver problem |
| `SyncLoadBalancerFailed` | Service | Cloud LB provisioning failed |
| `Evicted` | Pod | Node pressure (disk/memory) |
