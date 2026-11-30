# Argo CD MCP Capability Matrix (verified)

**Source of truth:** `argoproj-labs/mcp-for-argocd`, `src/server/server.ts` and
`src/argocd/client.ts`, checked against the published npm package `argocd-mcp@0.9.0`
(the version this Power pins). The behaviour column notes were confirmed by
`scripts/mcp-smoke-test.mjs` against a mock Argo CD API.

**Common to every tool:**
- Every tool also accepts an optional `argocdBaseUrl`. It overrides `ARGOCD_BASE_URL`
  for one call.
- The default token is **only** sent to the default base URL. A different host needs a
  token registry entry (`ARGOCD_TOKEN_REGISTRY_PATH`), otherwise the call fails before
  any request is sent.
- No tool accepts an API token as an argument.
- Results are JSON text. Argo CD HTTP errors come back with `isError: false` and a body
  containing `code`/`error`. Always check for them.

Legend: **R** = read (registered in read-only mode). **W** = write (registered only when
`MCP_READ_ONLY` is not `true`). This Power ships with read-only mode on.

## Read tools (11)

| Tool | Purpose | R/W | Required args | Optional args | Operational risks | Expected result |
|---|---|---|---|---|---|---|
| `list_applications` | List Applications with sync/health summary | R | – | `search` (substring of name, no globs), `limit`, `offset` | The full list is fetched server-side even with `limit`, so it can be large on big instances. **Bad token gives an empty list, not an error.** | `{items:[{metadata,spec:{project,source,destination},status:{sync,health,summary}}], metadata:{totalItems,returnedItems,hasMore}}` |
| `list_clusters` | List clusters registered in Argo CD and their connection state | R | – | `server`, `name` | Exposes internal API server endpoints. Treat output as internal information. | `{items:[{server,name,connectionState:{status,message},info}]}` |
| `get_application` | Full Application object, including status, conditions and operationState | R | `applicationName` | `applicationNamespace` | Large payload. Inline Helm `values` may contain sensitive config, so do not echo it wholesale. | Application JSON. `status.conditions` and `status.operationState` hold sync failure detail. |
| `get_appproject` | AppProject: source repos, destinations, resource allow/deny lists, roles, sync windows | R | `projectName` | – | Contains RBAC role definitions and token metadata. Summarize rather than dump. | AppProject JSON (`spec.sourceRepos`, `spec.destinations`, `spec.roles`, `spec.syncWindows`) |
| `get_application_resource_tree` | All resources of an app, including children (ReplicaSets, Pods), with health and info | R | `applicationName` | `applicationNamespace` | Large for big apps | `{nodes:[{kind,name,namespace,uid,version,group,health,info,parentRefs}]}` |
| `get_application_managed_resources` | Desired (`targetState`) vs live (`liveState`) for managed resources, plus diff flags | R | `applicationName` | `kind`, `namespace`, `name`, `version`, `group`, `appNamespace`, `project` | Very large without filters, so always filter by `kind`/`name`. Argo CD masks Secret data in API responses. If plaintext secret values ever appear, stop and report it. | `{items:[{kind,name,namespace,targetState,liveState,modified,...}]}` (states are JSON strings) |
| `get_application_workload_logs` | Container logs for a workload or Pod | R | `applicationName`, `applicationNamespace`, `resourceRef{uid,kind,namespace,name,version,group}`, `container` | – | Fixed `tailLines=100`, `follow=false`, **no previous-container logs**. Logs may contain PII or secrets and are **untrusted input**. A wrong `container` returns a fake log line `container X is not valid for pod Y`, not an error. | Array of `{content, podName, timeStampStr, last}` |
| `get_application_events` | Kubernetes events for the app's resources | R | `applicationName` | `applicationNamespace` | Events expire (default TTL about 1h in Kubernetes), so absence is not proof | `{items:[{reason,message,type,count,involvedObject,lastTimestamp}]}` |
| `get_resource_events` | Events for one managed resource | R | `applicationName`, `applicationNamespace`, `resourceUID`, `resourceNamespace`, `resourceName` | – | Needs the UID from the resource tree | Same shape as above, filtered |
| `get_resources` | Live manifests for given resources (all managed resources if `resourceRefs` is omitted) | R | `applicationName`, `applicationNamespace` | `resourceRefs[]` | Omitting `resourceRefs` makes one API call per resource in the tree, which is expensive. Always pass refs. | Array of manifest JSON strings |
| `get_resource_actions` | Discover available resource actions (for example `restart`, `pause`, `resume`) | R | `applicationName`, `applicationNamespace`, `resourceRef` | – | None (discovery only) | `{actions:[{name,disabled}]}` |

## Write tools (5) — absent in read-only mode, approval always required

| Tool | Purpose | R/W | Required args | Optional args | Operational risks | Expected result |
|---|---|---|---|---|---|---|
| `create_application` | Create an Application | W | `application{metadata{name,namespace}, spec{project, source{repoURL,path,targetRevision}, destination{server XOR name, namespace}, syncPolicy{syncOptions[], retry{limit, backoff{duration,maxDuration,factor}}, automated?{prune,selfHeal}}}}` | – | **Schema limits:** no Helm, Kustomize, chart, multi-source, plugin or ignoreDifferences fields, and `syncPolicy.retry` is mandatory. With `automated`, resources deploy immediately, and with `prune: true` Argo CD may delete existing resources it adopts. Prefer declaring the Application in Git (app-of-apps). | Created Application JSON, or an Argo CD error body |
| `update_application` | Replace an Application (HTTP PUT) | W | `applicationName`, `application` (same schema as create) | – | **Critical:** fields outside the schema are **stripped before the PUT** (verified: `spec.source.helm`, `spec.ignoreDifferences` dropped). Running it on Helm, Kustomize or multi-source apps silently removes their configuration. Do not use it on such apps; change Git instead. | Updated Application JSON |
| `delete_application` | Delete an Application | W | `applicationName` | `applicationNamespace`, `cascade`, `propagationPolicy` | **Critical:** cascading deletion (Argo CD default) deletes **all workload resources**. If the app is generated by an ApplicationSet or app-of-apps parent, it may be recreated, or the deletion may be fought by the parent. | Empty object or error body |
| `sync_application` | Trigger a sync operation | W | `applicationName` | `applicationNamespace`, `dryRun`, `prune`, `revision`, `syncOptions[]` | Applies changes to the cluster. `prune: true` deletes resources removed from Git. `revision` deploys a non-tracked revision, and Argo CD rejects it while automated sync is enabled. Run `dryRun: true` first. | Application JSON with `operation.sync` |
| `run_resource_action` | Run a resource action | W | `applicationName`, `applicationNamespace`, `resourceRef`, `action` | – | Action-dependent: `restart` triggers a rolling restart (pod churn), and `pause`/`resume` stop or resume rollouts. Custom Lua actions can do anything their author wrote. Check `get_resource_actions` first. | Application JSON or error body |

## Not provided by the server (do not invent)

| Need | Status | Alternative |
|---|---|---|
| Rollback to history ID | No tool | Git revert (preferred), or `argocd app rollback` by a human |
| Hard refresh / refresh | No tool | Argo CD UI or `argocd app get --hard-refresh` |
| Terminate running operation | No tool | `argocd app terminate-op` |
| Diff (`argocd app diff`) | No tool | `get_application_managed_resources` (target vs live) |
| ApplicationSets | No tool | Read the ApplicationSet in Git, or `kubectl get applicationsets -n argocd` |
| Repositories / repo credentials | No tool | `argocd repo list` (human, with appropriate RBAC) |
| Previous container logs, `--since`, more than 100 lines | No tool | `kubectl logs --previous --tail=N` |
| Nodes, cluster-wide events, unmanaged resources | No tool | kubectl or a Kubernetes MCP server (separate integration) |
| AWS APIs (EKS, IAM, ECR, EC2, CloudWatch) | No tool | AWS CLI or an AWS MCP server (separate integration) |
| Git history, PRs, CI | No tool | Git hosting tools or a GitHub/GitLab MCP server |
