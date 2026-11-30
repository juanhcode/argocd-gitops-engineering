# Sync Mechanics: Phases, Waves, Hooks and Health

## Sync order

A sync runs in **phases**: `PreSync` → `Sync` → `PostSync` (and `SyncFail` on failure). Within
each phase, resources are applied in **waves**:

1. Lowest `argocd.argoproj.io/sync-wave` first (default `0`, negative allowed).
2. Within a wave, by kind order (Namespaces, then CRDs, then others), then by name.
3. Argo CD waits until every resource in a wave is **Healthy** before starting the next
   wave.

```yaml
metadata:
  annotations:
    argocd.argoproj.io/sync-wave: "-1"   # e.g. ConfigMap/Secret before Deployment
```

**Troubleshooting implication:** a sync "stuck" in `Running` is often waiting on a
resource in an earlier wave that never becomes Healthy. Look at the lowest-wave resource
with `Progressing` or `Degraded` health.

## Hooks

```yaml
metadata:
  annotations:
    argocd.argoproj.io/hook: PreSync            # PreSync | Sync | PostSync | SyncFail | Skip
    argocd.argoproj.io/hook-delete-policy: BeforeHookCreation  # | HookSucceeded | HookFailed
```

- Typical use: a DB migration `Job` as `PreSync`, smoke test as `PostSync`, notification on
  `SyncFail`.
- A failed hook fails the operation. Its message appears in
  `status.operationState.syncResult.resources[]` with `hookPhase: Failed`.
- Without a delete policy, a completed Job stays and a re-sync fails with
  `field is immutable` or `already exists`. Use `BeforeHookCreation`.
- Helm hooks (`helm.sh/hook`) are translated: `pre-install`/`pre-upgrade` become `PreSync`,
  and `post-install`/`post-upgrade` become `PostSync`.

## Per-resource sync options (annotation)

```yaml
argocd.argoproj.io/sync-options: Prune=false,ServerSideApply=true
argocd.argoproj.io/compare-options: IgnoreExtraneous
```

- `Prune=false` protects the resource from pruning.
- `Delete=false` keeps it on app deletion.
- `Replace=true` uses `kubectl replace`/`create`. This is destructive for some kinds; use
  only when necessary.
- `SkipDryRunOnMissingResource=true` is for CRs whose CRD is created in the same sync.

## Health assessment

Built-in health checks:
- **Deployment / StatefulSet / DaemonSet / ReplicaSet:** Progressing until the rollout
  completes. Degraded if `ProgressDeadlineExceeded`.
- **Pod:** Degraded on `CrashLoopBackOff`, `ImagePullBackOff`, `ErrImagePull`, failed or
  OOMKilled containers. Progressing while Pending or initializing.
- **Service (LoadBalancer):** Progressing until it has an ingress IP or hostname.
- **Ingress:** Progressing until `status.loadBalancer.ingress` is populated.
- **PVC:** Progressing while Pending, Healthy when Bound.
- **Job:** Progressing while running, Degraded on failure.
- **Argo Rollouts, cert-manager and many CRDs:** bundled Lua health checks.

Custom health checks are configured in `argocd-cm`
(`resource.customizations.health.<group>_<kind>`) as Lua. A CRD with no health check is
considered Healthy once it exists, which can hide failures.

## Diff customization

Fields managed by controllers cause permanent `OutOfSync` unless ignored:

```yaml
spec:
  ignoreDifferences:
    - group: apps
      kind: Deployment
      jsonPointers: [/spec/replicas]          # HPA-managed
    - group: admissionregistration.k8s.io
      kind: MutatingWebhookConfiguration
      jqPathExpressions: ['.webhooks[]?.clientConfig.caBundle']
  syncPolicy:
    syncOptions: [RespectIgnoreDifferences=true]
```
