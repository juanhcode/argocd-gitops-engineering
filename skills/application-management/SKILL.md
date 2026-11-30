---
name: application-management
description: Inspect and manage Argo CD Applications, AppProjects and registered clusters through the Argo CD MCP server. Use to list or search applications, summarize fleet health, inspect an application's source, destination and sync policy, review AppProject restrictions and sync windows, check cluster connection state, or prepare an approval-gated create, update or delete of an Application. Keywords - list applications, application status, appproject, argocd project, registered clusters, create application, delete application, update application.
license: Apache-2.0
metadata:
  power: argocd-gitops-engineering
  version: "1.0.0"
---

# Application Management

Read the `argocd-fundamentals` skill first for result-reading pitfalls and the response
format.

## Inspection workflows (read-only, no approval needed)

### Fleet overview
1. `list_applications`. On large instances use `limit` (for example 50) and page with `offset`
   while `metadata.hasMore` is true. Use `search` for name substrings. Globs are not
   supported.
2. If `totalItems` is `0`, **do not conclude the instance is empty**. Call `list_clusters`
   or `get_application` on a known name and check for `code: 16` (authentication) or
   `code: 7` (permission denied). An RBAC policy that hides apps also produces an empty
   list.
3. Group the results by `status.health.status` and `status.sync.status`. Report counts,
   then list every non-`Healthy` or non-`Synced` app with its project and destination.

### Single application
1. `get_application` (`applicationNamespace` if apps-in-any-namespace is used).
2. Extract and report:
   - Source: `spec.source` or `spec.sources[]` (repoURL, path or chart, targetRevision,
     `helm`/`kustomize` blocks present?)
   - Destination: `spec.destination.server|name` and `namespace`
   - Policy: `spec.syncPolicy.automated` (prune, selfHeal), `syncOptions`, `retry`
   - State: `status.sync.status` and `revision`, `status.health.status`,
     `status.operationState.phase` and `message`, and every `status.conditions[]` entry
   - `status.summary.images` (deployed images) and `status.history` (last revisions)
3. If health or sync is not good, hand off to `deployment-troubleshooting`.

### AppProject review
`get_appproject` → summarize:
- `sourceRepos` (is `*` used? that is a governance finding)
- `destinations` (wildcard server or namespace?)
- `clusterResourceWhitelist` / `namespaceResourceBlacklist`
- `roles` (names and policies only, never token material)
- `syncWindows` (kind `allow|deny`, schedule, duration, `manualSync`). An active deny
  window explains why syncs are not happening.

Many sync failures stem from project restrictions. Check the project whenever you see
messages such as `application destination ... is not permitted in project` or
`resource ... is not permitted in project`.

### Cluster connectivity
`list_clusters` → for each cluster report `name`, `server` host and `connectionState.status`
and `message`. `Failed` with `the server has asked for the client to provide credentials`
points to expired or invalid cluster credentials. On EKS, hand off to `eks-integration`.

## Write workflows (approval-gated)

These tools exist only when the operator has deliberately disabled read-only mode. Before
calling any of them, apply the approval protocol in `security-and-governance`. In short:
state exactly what will change, its blast radius and risk, show the full payload, and wait
for explicit "approve" from the user for this specific action.

### Prefer Git over API mutation
In a GitOps setup, Applications themselves should be declared in Git (app-of-apps,
ApplicationSet, or a bootstrap repository). Creating or updating them through the API
causes drift from Git, and a parent app with self-heal will revert or fight the change.
Before any write:
1. Check `metadata.ownerReferences`, `annotations` and `labels` (from `get_application`) for
   signs of an ApplicationSet or parent app: an owner of kind `ApplicationSet`, an
   `argocd.argoproj.io/tracking-id` annotation (annotation tracking, the default in Argo CD
   3.x), or an `argocd.argoproj.io/instance` label (label tracking).
2. If it is managed, recommend a Git change instead and stop.

### create_application
Constraints of the server's schema (verified):
- Single `source` with `repoURL`, `path`, `targetRevision` only. **No Helm values, Kustomize
  options, chart field, multi-source or plugin configuration.** Apps that need those
  must be created from Git or the Argo CD UI/CLI.
- `syncPolicy.syncOptions` (array) and `syncPolicy.retry` (limit + backoff) are
  **required**.
- Destination must set exactly one of `server` or `name`.
- Default recommendation: **omit `automated`** so the first sync is manual and reviewable.

### update_application — read before using
The tool performs a full PUT of a payload restricted to the schema above. Any field
outside it (`spec.source.helm`, `kustomize`, `sources`, `ignoreDifferences`,
`revisionHistoryLimit`, `info`, and so on) is **stripped and therefore removed** from
the live Application.
- Run `get_application` first. If the spec contains **any** field outside the schema, do
  **not** use `update_application`. Explain why and propose a Git change.
- Otherwise, show a field-by-field before/after diff in the approval request.

### delete_application
- Cascading delete (the Argo CD default) removes every managed Kubernetes resource:
  Deployments, Services, PVCs and their data, per reclaim policy.
- `cascade: false` removes only the Application object and orphans the workloads.
- If the app is generated by an ApplicationSet or a parent app, deletion is either undone
  or must be done in Git.
- Risk level is always **High** or **Critical** in production. Show the resource tree
  (`get_application_resource_tree`) in the approval request so the user sees what will
  be deleted.
