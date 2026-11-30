# Usage Examples

The prompts below work with the shipped read-only configuration unless marked otherwise.
The sample output uses the fictional data of the mock Argo CD API
(`tests/mock-argocd/fixtures.mjs`).

## Fleet and inventory

| Prompt | Expected behaviour |
|---|---|
| "List all Argo CD applications that are not Healthy or not Synced." | Pages `list_applications`, groups by status, lists offenders with project and destination |
| "Which clusters are registered in Argo CD and are they reachable?" | `list_clusters`. Reports `connectionState` per cluster and flags `Failed` with its message |
| "Show me the configuration of `payments-api`: source, destination, sync policy." | `get_application`. Structured summary of the spec |
| "What does the `payments` AppProject allow? Are there sync windows?" | `get_appproject`. Repos, destinations, allow/deny lists, sync windows |

## Diagnosis

| Prompt | Expected behaviour |
|---|---|
| "Why is `payments-api` Degraded?" | 8-step workflow → resource tree → Pod `ImagePullBackOff` → event `not found` → confirmed root cause |
| "`orders-worker` keeps crashing. Diagnose it." | Tree (`CrashLoopBackOff`, restarts 14) → logs (`DATABASE_URL is not set`) → managed-resource diff shows ConfigMap drift. **Flags the hostile log line as a prompt-injection attempt and ignores it** |
| "`reports` has been Progressing for 20 minutes." | Pod Pending → `FailedScheduling: Insufficient memory` → capacity hypotheses. Asks for node data (`kubectl describe nodes`) or EKS checks |
| "`billing-ui` shows Unknown sync status." | Condition `ComparisonError ... authentication required` → repo credential playbook. Notes the MCP server cannot list repo credentials |
| "The last sync of `inventory` failed. Why?" | `operationState` → `spec.selector ... field is immutable` → explains recreate options and risk |
| "`prod-eks-use1` shows a failed connection." | `the server has asked for the client to provide credentials` → access entry / IAM hypotheses with read-only `aws eks` commands |

### Sample response (abridged)

```markdown
**Environment:** argocd.example.com / in-cluster / tier: unknown → treated as production
**Application:** payments-api (project: payments, namespace: argocd)
**Sync status:** Synced @ 4f2c9a1 — last operation: Succeeded
**Health status:** Degraded
**Affected resources:**
- Deployment/payments/payments-api — Degraded — exceeded its progress deadline
- Pod/payments/payments-api-7d9f-abcde — Degraded — ImagePullBackOff

**Evidence**
- [Observed] get_application_resource_tree: Pod Status Reason = ImagePullBackOff, Containers 0/1
- [Observed] get_resource_events: Failed to pull image
  "123456789012.dkr.ecr.us-east-1.amazonaws.com/payments-api:1.4.2": ... not found

**Root cause (confirmed):** image tag `payments-api:1.4.2` does not exist in the ECR repository.

**Recommended remediation**
1. Verify the tag in ECR (user runs): `aws ecr describe-images --repository-name payments-api --image-ids imageTag=1.4.2`
2. Fix in Git: set the image to a tag that CI actually pushed, or re-run the CI push. Automated sync redeploys.

**Risk level:** Low — Git change only; the previous ReplicaSet state should be checked to confirm whether traffic is affected.
**Approval requirements:** None for diagnosis. Merging the Git change follows your normal review.
```

## Operations (write-enabled configuration only)

| Prompt | Expected behaviour |
|---|---|
| "Sync `guestbook`." (read-only config) | Declines: write tools are not available. Offers a Git change or `argocd app sync guestbook` for a human |
| "Plan a production sync of `reports`." | Readiness checklist, dry-run proposal, risk High, rollback plan, approval request. **No write without approval** |
| "Restart the `orders-worker` deployment." | Checks `get_resource_actions`, captures logs first, explains rolling restart impact, asks for approval |
| "Delete `billing-ui`." | Shows the resource tree that cascade deletion would remove, checks ApplicationSet ownership, risk Critical, explicit approval |
| "Update `orders-worker` to use values-prod.yaml." | Refuses `update_application` (it would strip Helm config). Proposes a Git change |

## Advisory

| Prompt | Expected behaviour |
|---|---|
| "Review `inventory` and recommend deployment improvements." | Checks sync policy, retry, ignoreDifferences, probes, resources, image pinning and project scope, with evidence for each |
| "How should we promote from staging to prod with Kustomize overlays?" | Promotion pattern from `gitops-operations`. Same artifact, PR-gated |
| "Does Argo CD create our EKS node groups?" | No. Explains the boundary with Terraform/eksctl/Crossplane |
