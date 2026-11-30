# Playbooks: Sync and Configuration Failures

Each playbook gives you the signals, the evidence to gather (tools), how to tell the causes
apart, the remediation, and the risk. Always finish with the response format from
`argocd-fundamentals`.

---

## OutOfSync

**Signals:** `status.sync.status: OutOfSync`. Health may be fine.

**Gather**
1. `get_application` → `spec.syncPolicy` (automated?), `status.operationState`, conditions.
2. `get_application_managed_resources` filtered by `kind`/`name` → items with
   `modified: true`. Compare `targetState` vs `liveState`.

**Discriminate**
| Evidence | Likely cause |
|---|---|
| Manual sync policy, Git revision newer than last sync | Pending change, awaiting sync (normal) |
| Live has fields the target lacks (replicas, annotations, `caBundle`) and they come back after sync | Controller or mutating webhook drift. See § Perpetual OutOfSync |
| Target has a resource that live lacks | Missing resource (see below) or a failed apply |
| `operationState.phase: Failed` | Failed sync (see below) |
| Auto-sync enabled but no recent operation | Sync window deny (`get_appproject` → `syncWindows`), auto-sync disabled by error, or `selfHeal` off |
| Diff on defaulted fields only (e.g. `protocol: TCP`) | Normalization noise; consider `ServerSideApply=true` or ignoreDifferences |

**Remediate:** Sync (approval), add `ignoreDifferences` in Git, or fix the change in Git.
**Risk:** Sync = Medium to High in prod (it applies all pending changes, not only the diff
you looked at). Ignore rules = Low.

---

## Perpetual OutOfSync after a successful sync

**Signals:** the last sync succeeded, yet the app is `OutOfSync` again on the **same Git
revision**. With `selfHeal` on, Argo CD keeps re-syncing and the drift keeps coming back.
Health is usually fine.

**Gather**
1. `get_application` → `status.operationState` (`phase: Succeeded`, `finishedAt`,
   `syncResult.revision`), `status.sync.revision`, and `status.history`. Several history
   entries for the **same revision** in a short time mean a self-heal loop.
2. `get_application_managed_resources` filtered by `kind`/`name` → the `modified: true`
   items. Compare `targetState` with `liveState` and list the exact fields that differ.
3. If `liveState` includes `metadata.managedFields`, the `manager` that owns the drifting
   field names the writer. If it does not, ask the user to run (read-only):
   `kubectl get <kind> <name> -n <ns> --show-managed-fields -o yaml`.
4. `get_application_events` for repeated sync or update events on that resource.

**Discriminate**
| Evidence | Likely cause |
|---|---|
| Same revision re-synced repeatedly; drifting field is not in Git (e.g. `spec.replicas` with an HPA, `caBundle` on a webhook or CRD, an injected annotation or label) | **Controller or mutating webhook owns the field** (HPA/KEDA, cert-manager CA injector, a mesh injector, a Kyverno or Gatekeeper mutation, an operator) |
| Drifting field **is** in Git with a different value, and a controller resets it | Two owners for one field. Decide which one wins; usually remove the field from Git |
| Only defaulted fields differ (`protocol: TCP`, empty `resources`, `imagePullPolicy`) | Normalization noise, not a writer. `ServerSideApply=true` or a narrow ignore rule |
| Drift appeared once and stays until the next sync | Manual change (`kubectl edit`/`scale`). Ordinary drift, not this playbook |
| `status.sync.revision` changes on every reconcile | Git keeps changing (CI bumps a tag or timestamp). Fix the pipeline, not the diff |

**Confidence:** the MCP server gives a snapshot, not a diff history. Report the cause as
**confirmed** only with evidence that the field returns after a sync: repeated history
entries for one revision, or a `finishedAt` older than the live change. Otherwise present it
as a ranked hypothesis and say what would confirm it.

**Remediate** (always in Git, never through the API):
- Add the narrowest `ignoreDifferences` rule to the Application manifest in Git: one `kind`
  and one path (`jsonPointers` or `jqPathExpressions`), or `managedFieldsManagers` naming the
  controller. Add `RespectIgnoreDifferences=true` to `syncOptions` so sync does not
  overwrite the field either:
  ```yaml
  spec:
    ignoreDifferences:
      - group: admissionregistration.k8s.io
        kind: MutatingWebhookConfiguration
        name: my-webhook
        jqPathExpressions: ['.webhooks[]?.clientConfig.caBundle']
    syncPolicy:
      syncOptions: [RespectIgnoreDifferences=true]
  ```
- For HPA-managed replicas, removing `spec.replicas` from the Git manifest is often cleaner
  than ignoring it.
- A rule that applies to every app belongs in `argocd-cm`
  (`resource.customizations.ignoreDifferences.<group>_<kind>`), owned by the platform team.
- **Never** use `update_application` to add the rule: the server strips `ignoreDifferences`
  before the PUT (see the capability matrix).
- Do not turn off `selfHeal` as the fix. That hides the loop and lets real drift through.

**Risk:** Low for a narrow rule. A broad rule (a whole `kind`, or `/spec`) hides real
drift on those fields, so keep the path as specific as the evidence allows.

---

## Failed synchronization

**Signals:** `operationState.phase: Failed|Error`, condition `SyncError`, or app stuck
`Running`.

**Gather:** `get_application` → `operationState.message` and
`operationState.syncResult.resources[]` (per-resource `status`, `message`, `hookPhase`).

**Discriminate**
| Message contains | Cause |
|---|---|
| `field is immutable` | Changing immutable fields (Deployment `selector`, Service `clusterIP`, Job `template`, PVC `storageClassName`). Needs recreate (`Replace=true` on that resource, or delete and recreate, with approval) |
| `is forbidden` / `cannot create resource` | Argo CD's cluster service account lacks RBAC on the destination cluster, or ResourceQuota is exceeded |
| `not permitted in project` | AppProject restriction (`get_appproject`) |
| `the server could not find the requested resource` / `no matches for kind` | CRD not installed yet. Order with sync waves or `SkipDryRunOnMissingResource=true` |
| `admission webhook ... denied the request` | Policy engine (Kyverno, Gatekeeper) or webhook rejected the manifest. Read the policy message |
| hook `Failed` | PreSync/PostSync Job failed. Get its logs |
| `exceeded quota` | ResourceQuota in namespace (see workload-failures § insufficient resources) |
| still `Running` for a long time | Waiting on an earlier wave resource to become Healthy |

**Remediate:** Fix the manifest or project in Git. Recreate for immutable fields only with
approval, and say what downtime it causes.
**Risk:** Medium to Critical (recreating Services changes IPs; recreating PVCs can lose data).

---

## Invalid manifests

**Signals:** `ComparisonError` or `InvalidSpecError`, sync `Unknown`, or a failed dry-run
during sync.

**Discriminate**
| Message | Cause |
|---|---|
| `error converting YAML to JSON` / `yaml: line N` | YAML syntax |
| `unknown field "..."` / `strict decoding error` | Schema mismatch (typo, wrong apiVersion) |
| `no matches for kind ... in version ...` | Deprecated or removed API version, or missing CRD |
| `InvalidSpecError: ... destination ...` | App spec itself is invalid (destination, project) |

**Remediate:** Fix in Git. Validate locally (`kubectl apply --dry-run=server -f`,
`kubeconform`). **Risk:** Low (Git change), but verify before merge.

---

## Repository authentication failures

**Signals:** `ComparisonError` with `authentication required`, `Repository not found`,
`permission denied (publickey)`, `x509: certificate signed by unknown authority`, or
`unable to resolve 'main' to a commit SHA`.

**Gather:** `get_application` → condition message, `spec.source.repoURL`. The MCP server
**cannot** list repositories or credentials.

**Discriminate**
| Message | Cause |
|---|---|
| `authentication required` / `Repository not found` | Missing or expired credential, or wrong URL (private repos often answer "not found") |
| `permission denied (publickey)` | SSH key not registered or wrong key |
| `x509: ...unknown authority` | Private CA not in Argo CD's TLS certs (`argocd-tls-certs-cm`). Fix the CA trust; **do not** recommend `insecure: true` |
| `unable to resolve '<rev>'` | Branch, tag or SHA does not exist |
| `rate limit` / `429` | Git host throttling; consider webhooks and fewer refreshes |

**Remediate:** Rotate or re-add the repo credential (human, `argocd repo add` or a declarative
Secret with label `argocd.argoproj.io/secret-type: repository`), fix the URL, or fix the
revision. **Risk:** Low to Medium; credential handling per `security-and-governance`.

---

## Helm / Kustomize rendering failures

**Signals:** `ComparisonError` containing `helm template`, `failed to generate manifest`,
`kustomize build`, `Error: ... template: ...`, `nil pointer evaluating`, or
`execution error at`.

**Discriminate**
| Message | Cause |
|---|---|
| `nil pointer evaluating interface {}.x` | Missing value referenced by a template |
| `execution error at (...): ...` | Chart `required`/`fail`. The message names the missing value |
| `chart ... not found` / `failed to fetch` | Chart repo URL, version or credential |
| `valueFiles ... no such file` | Wrong path in `valueFiles` (relative to the chart path, or `$values` ref for multi-source) |
| `accumulating resources` / `no such file` (kustomize) | Wrong path in `resources:` or missing remote base |
| `plugin ... not found` | Config management plugin sidecar missing |

**Reproduce locally (user):** `helm template <release> <chart> -f values.yaml --version X`
or `kustomize build overlays/prod`.
**Remediate:** Fix values or paths in Git. **Risk:** Low.

---

## Resource conflicts

**Signals:** `SharedResourceWarning`, `RepeatedResourceWarning`, a resource that flips
between apps, or `apply` conflicts (`conflict with "<manager>"` under server-side apply).

**Discriminate**
| Evidence | Cause |
|---|---|
| `SharedResourceWarning: ... is part of applications A and B` | Two apps manage the same object. Remove it from one |
| `RepeatedResourceWarning` | Same object defined twice in one app's manifests |
| SSA `conflict with "kubectl-client-side-apply"` or operator | Another field manager owns the fields |
| Object keeps reverting after sync | An operator or HPA reconciles it. Use `ignoreDifferences` |

**Remediate:** Single ownership in Git. `FailOnSharedResource=true` prevents recurrence.
**Risk:** Medium; removing an object from an app with prune enabled can delete it.

---

## Missing Kubernetes resources

**Signals:** health `Missing` on the app or on resources; resources in Git not in the tree.

**Discriminate**
| Evidence | Cause |
|---|---|
| App manual sync, never synced since the resource was added | Not yet synced |
| Resource excluded (`ExcludedResourceWarning`) | `resource.exclusions` in `argocd-cm` or project deny-list |
| Resource kind not permitted in project | AppProject `clusterResourceWhitelist` / `namespaceResourceBlacklist` |
| Resource deleted live, selfHeal off | Manual deletion; sync restores it |
| Rendered output lacks it | Helm condition, `{{ if }}` or Kustomize patch dropped it. Render locally |

**Remediate:** Sync (approval) or fix Git or project. **Risk:** Low to Medium.
