---
name: production-operations
description: Controlled execution of Argo CD changes in production - pre-change readiness checks, sync windows, dry-run then sync procedure, resource actions such as restart, post-change verification, incident response triage across a fleet, and change records. Use when planning or executing a production sync or restart, during an incident affecting GitOps-managed services, or when verifying a deployment. Keywords - production, prod sync, change management, maintenance window, sync window, deploy to production, restart deployment, incident, post-deployment verification, runbook.
license: Apache-2.0
metadata:
  power: argocd-gitops-engineering
  version: "1.0.0"
---

# Production Operations

All writes follow the approval protocol in `security-and-governance`. With the default
read-only configuration, this skill produces **plans and runbooks for humans to
execute**, and the agent performs only the read-only verification steps.

## 1. Pre-change readiness (read-only)

Run all of these and report them as a checklist before asking for approval:

- [ ] `get_application`: current sync and health. **Do not stack a change on a Degraded
      app** without explicitly acknowledging it.
- [ ] `status.operationState.phase` is not `Running`. Concurrent operations are rejected,
      and terminating one needs the CLI.
- [ ] `get_appproject` → `syncWindows`: is a deny window active, or is an allow window
      required? Does `manualSync` apply?
- [ ] Owner check: ApplicationSet or parent app (see `application-management`).
- [ ] Pending diff: `get_application_managed_resources` (filtered) shows exactly the
      expected changes and nothing else.
- [ ] Destructive elements in the diff: resources to be pruned, immutable-field changes,
      CRD changes, PVC or StatefulSet changes, Namespace deletions.
- [ ] Hooks: PreSync migrations present? Is the migration backward compatible?
- [ ] Rollback plan identified (last good revision from `status.history`).
- [ ] Dependencies healthy: other apps in the same project or namespace
      (`list_applications` with `search`).

## 2. Controlled sync procedure

1. **Dry run** (approval: Low): `sync_application` with `dryRun: true`. Report the result.
2. **Approval request** with the readiness checklist, dry-run output, risk level (prod sync
   is at least High), blast radius and rollback plan.
3. **Sync** exactly as approved. Default to `prune: false` unless pruning was explicitly
   reviewed and approved. For large apps consider `syncOptions: ["ApplyOutOfSyncOnly=true"]`.
4. **Monitor:** poll `get_application` at sensible intervals (for example every 30 to 60s)
   until `operationState.phase` is terminal. Do not poll in a tight loop.
5. **Verify** (section 4).

If the sync fails: stop and do not retry automatically. Diagnose with
`deployment-troubleshooting` and present the options.

## 3. Resource actions (e.g. restart)

1. `get_resource_actions` to confirm the action exists and is not `disabled`.
2. Explain the effect. `restart` performs a rolling restart: new Pods, respecting
   `maxUnavailable`/PDBs. It is **not** a fix for a bad config, and it destroys the
   evidence in the current container logs, so capture logs first.
3. Approval (High in prod), execute, verify.

## 4. Post-change verification

Report all of the following:
- `status.sync.status == Synced` at the **intended revision** (`status.sync.revision`).
- `status.health.status == Healthy`, or `Progressing` and trending, re-checked within the
  progress deadline.
- Resource tree: no Degraded nodes. New ReplicaSet has all Pods Ready, and the old one is
  scaled down.
- Events since the change: no new `Warning` events (BackOff, Unhealthy, FailedScheduling).
- Logs of one new Pod: start-up without errors (quote 1 to 3 relevant lines).
- `status.summary.images` shows the expected image tags or digests.

Outside MCP visibility, recommend: service-level metrics (error rate, latency), synthetic
checks, and dashboards owned by the team.

## 5. Incident triage across a fleet

1. `list_applications` (paged). Filter non-Healthy or non-Synced. Check for `code` error
   bodies first (see `argocd-fundamentals`).
2. Group by cluster (`spec.destination`) and by project. Many failures on one cluster point
   to a cluster or infrastructure problem (`list_clusters`, `eks-integration`). Many
   failures across one repo point to a repo, credential or rendering problem.
3. Group by time: correlate `operationState.finishedAt` and `status.history[].deployedAt`
   with incident start. "What changed?" is the most valuable question.
4. Diagnose the highest-impact app first with `deployment-troubleshooting`.
5. During an incident, freeze unrelated syncs. Recommend a deny sync window (set in Git
   on the AppProject) rather than disabling automation app by app.

## 6. Change record

At the end of any approved write, emit a short record:

```markdown
**Change:** <tool + key args>   **Approved by:** <user, in conversation>   **Time:** <UTC>
**Target:** <argocd host> / <app> / <cluster>/<namespace>
**Before:** sync=<..>@<rev> health=<..>   **After:** sync=<..>@<rev> health=<..>
**Verification:** <pass/fail per check>   **Follow-ups:** <Git PR to reconcile, tickets>
```
