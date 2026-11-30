---
name: gitops-operations
description: GitOps operating practices with Argo CD - automated vs manual sync, prune, self-heal, sync options, sync waves and hooks, health assessment, rollback strategies, Git-based environment promotion, ApplicationSets, multi-cluster delivery, and Helm or Kustomize rendering. Use when designing or reviewing sync policy, planning a rollback or promotion, explaining waves and hooks, or recommending deployment improvements. Keywords - sync policy, automated sync, self-heal, prune, sync wave, sync hook, rollback, promotion, applicationset, app of apps, helm, kustomize, multi-cluster.
license: Apache-2.0
metadata:
  power: argocd-gitops-engineering
  version: "1.0.0"
---

# GitOps Operations

## GitOps principles applied to Argo CD

1. **Declarative.** The whole desired state, Applications included, is expressed as
   manifests.
2. **Versioned and immutable.** Git history is the audit log, and every change is a commit.
3. **Pulled automatically.** The Argo CD controller pulls and applies. CI does not push
   with `kubectl`.
4. **Continuously reconciled.** Drift is detected and, with self-heal, corrected.

Consequence for every recommendation: **the durable fix is a Git change**. API actions
(sync, resource actions) are operational levers, and a manual live edit is temporary at
best. With self-heal it is reverted within seconds.

## Sync policy decision guide

| Setting | Effect | Recommend when | Caution |
|---|---|---|---|
| Manual sync | A human or pipeline triggers syncs | Early adoption, regulated prod, stateful systems | Drift accumulates if nobody syncs |
| `automated` | Sync on every Git change | Most stateless services in dev, staging and prod | Every merge deploys, so the merge becomes the approval gate |
| `automated.prune` | Delete resources removed from Git | Mature repos with review | A wrong path or refactor can delete live resources. Pair with `PruneLast=true`, and protect critical objects with `argocd.argoproj.io/sync-options: Prune=false` |
| `automated.selfHeal` | Revert live drift | You want Git to be authoritative | Fights HPA or operators unless `ignoreDifferences` covers their fields |
| `retry` | Retries failed syncs with backoff | Always, with limits | Can hide a persistent failure; read `operationState` |

Useful `syncOptions`: `CreateNamespace=true`, `PruneLast=true`, `ApplyOutOfSyncOnly=true`
(large apps), `ServerSideApply=true` (large CRDs, field-manager conflicts),
`RespectIgnoreDifferences=true`, `Replace=true` (destructive, last resort), and
`FailOnSharedResource=true`.

Details on waves, hooks and health: [references/sync-mechanics.md](references/sync-mechanics.md).

## Rollback strategies (in order of preference)

1. **Git revert** of the offending commit. It preserves the audit trail, works with
   automated sync, and is what every other environment will also see.
2. **Pin `targetRevision`** to a known-good tag or SHA in Git (temporary, then revert).
3. **Sync to a past revision** (`sync_application` with `revision`), as an emergency lever
   only and with approval. While automated sync is enabled, Argo CD rejects a sync to a
   revision other than `targetRevision` (FailedPrecondition). Disable automation in Git
   first, then re-enable it once Git is fixed.
4. **`argocd app rollback <app> <history-id>`** (CLI, human-run). There is no MCP tool for
   it. Argo CD refuses it while automated sync is enabled.

Never recommend rolling back by editing live resources.

Promotion patterns and rollback examples: [references/promotion-and-rollback.md](references/promotion-and-rollback.md).

## Helm and Kustomize in Argo CD

- Argo CD **renders** Helm charts with `helm template` semantics. It does not run
  `helm install`, so there are no Helm releases and `helm ls` shows nothing. Helm hooks are
  mapped to Argo CD hooks.
- Rendering errors surface as `ComparisonError` conditions on the Application, with sync
  `Unknown`. To reproduce locally: `helm template <chart> -f <values>` or
  `kustomize build <path>` (or `kubectl kustomize`).
- Value precedence (Helm): `valuesObject` and `values` (inline) override `valueFiles`, and
  `parameters` override both.
- Multi-source apps (`spec.sources`) often use a `$values` ref to pull value files from a
  second repo.

## ApplicationSets and multi-cluster

- An ApplicationSet generates Applications from generators (list, cluster, git directory or
  file, matrix, merge, pull request). **The MCP server has no ApplicationSet tool.** You can
  only see the generated Applications, recognizable by an owner reference or labels. Read
  the ApplicationSet from Git or ask the user for `kubectl get applicationset -n argocd -o yaml`.
- Editing or deleting a generated Application via the API is futile: the ApplicationSet
  controller regenerates it. Change the ApplicationSet template or generator in Git.
- `preserveResourcesOnDeletion` and `syncPolicy.applicationsSync` govern what happens to
  generated apps. Review them before removing generator entries.
- Multi-cluster: destination clusters are registered in Argo CD (`list_clusters`). Prefer
  `destination.name` over raw server URLs for readability, and restrict per-project
  destinations in AppProjects.

## Recommending deployment improvements

When asked to review an application, check and report on:
- Sync policy fits the environment tier (see the table above).
- `retry` configured with sane limits.
- `ignoreDifferences` present for controller-managed fields (HPA `spec.replicas`, webhook
  `caBundle`).
- Readiness and liveness probes, and resource requests and limits, on workloads (from
  `get_resources`).
- Images pinned by tag or digest, never `latest` (`status.summary.images`).
- AppProject is not `default` with wildcard repos or destinations for production apps.
- Waves or hooks used for ordering (DB migrations before app), not `sleep` init
  containers.
- `revisionHistoryLimit` set, and the same Git revision promoted through environments.

Label every recommendation with the evidence that triggered it.
