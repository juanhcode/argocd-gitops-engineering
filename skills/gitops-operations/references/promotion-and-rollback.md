# Promotion and Rollback Patterns

## Repository layouts

**Kustomize overlays (one repo, one directory per env):**
```
apps/payments-api/
  base/                 # Deployment, Service, ...
  overlays/dev/         # kustomization.yaml: images: newTag: 1.5.0
  overlays/staging/
  overlays/prod/
```
Promotion = a PR that changes `overlays/<next-env>` to the artifact version already
validated in the previous env.

**Helm values per env:**
```
charts/payments-api/            # chart (or external chart reference)
envs/dev/values.yaml            # image.tag: 1.5.0
envs/staging/values.yaml
envs/prod/values.yaml
```

**Rules that keep promotion safe:**
- Promote the **same immutable artifact** (image digest or tag) through environments.
  Never rebuild per env.
- Keep env differences in config, not in templates.
- Do not point production at a moving branch head of a shared branch without review.
  Prefer a dedicated path plus PR approval, or a pinned tag for `targetRevision`.
- Automate the dev → staging promotion PR. Gate staging → prod on human approval and checks.

## ApplicationSet per-environment generation

```yaml
apiVersion: argoproj.io/v1alpha1
kind: ApplicationSet
metadata: { name: payments-api, namespace: argocd }
spec:
  goTemplate: true
  generators:
    - list:
        elements:
          - { env: staging, cluster: staging-eks }
          - { env: prod,    cluster: prod-eks-use1 }
  template:
    metadata: { name: 'payments-api-{{.env}}' }
    spec:
      project: payments
      source:
        repoURL: https://git.example.com/platform/deployments.git
        targetRevision: main
        path: 'apps/payments-api/overlays/{{.env}}'
      destination: { name: '{{.cluster}}', namespace: payments }
      syncPolicy:
        automated: { prune: true, selfHeal: true }
        syncOptions: [CreateNamespace=true, PruneLast=true]
```

## Rollback playbook

1. **Identify the last good revision.** Use `get_application` → `status.history[]` (each
   entry has `revision`, `deployedAt`, `id`) and correlate with `status.summary.images`.
2. **Preferred: Git revert.**
   ```bash
   git revert <bad-commit-sha>        # in the deployment repo
   # open PR → review → merge; automated sync deploys the revert
   ```
3. **Emergency (approval required):**
   - If automated sync is enabled, first disable it **in Git**. Argo CD rejects syncing to a
     revision other than `targetRevision` while automation is on.
   - `sync_application` with `revision: <last-good-sha>` and `dryRun: true`, review, then
     without `dryRun`.
   - Follow up with a Git change so Git again matches what is running.
4. **Verify** with the post-change checks in `production-operations`.

Note: rolling back application manifests does not roll back data migrations. Check for
PreSync migration hooks in the bad revision before rolling back stateful services.
