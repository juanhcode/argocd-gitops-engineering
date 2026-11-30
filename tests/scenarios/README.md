# Disposable Kubernetes Scenarios (kind)

Live end-to-end environment for validating the Power against a **real** Argo CD, on a
throwaway local cluster. Never point these scripts or the Power's write mode at shared or
production infrastructure.

## Requirements

`docker`, `kind`, `kubectl`, `argocd` CLI, and internet access to pull images and Argo CD
manifests. Argo CD pulls the scenario manifests from `REPO_URL`, so the repository must be
published, or set `REPO_URL` to your fork.

## Run

```bash
tests/scenarios/kind-setup.sh up
kubectl --context kind-argocd-power-test -n argocd port-forward --address 127.0.0.1 svc/argocd-server 8080:80 &
export ARGOCD_BASE_URL=http://127.0.0.1:8080
export ARGOCD_API_TOKEN="$(tests/scenarios/kind-setup.sh token)"
# launch Kiro from this shell, approve the two env vars, then use tests/prompts/scenarios.md
tests/scenarios/kind-setup.sh down   # when finished
```

The script refuses to act on any context other than `kind-argocd-power-test` pointing at a
loopback API server. Argo CD runs with `server.insecure=true` (plain HTTP inside the
cluster). That is acceptable **only** here, because access goes through a loopback-only
`kubectl port-forward` that is itself tunnelled over the kind API server's TLS.

## Scenarios

| Application | Path | Expected Argo CD state | Playbook exercised |
|---|---|---|---|
| `healthy-baseline` | `manifests/healthy-baseline` | Synced / Healthy | Control |
| `image-pull-backoff` | `manifests/image-pull-backoff` | Synced / Degraded | ImagePullBackOff |
| `crash-loop` | `manifests/crash-loop` | Synced / Degraded | CrashLoopBackOff (logs show missing `DATABASE_URL`) |
| `pending-pod` | `manifests/pending-pod` | Synced / Progressing → Degraded | Pending, insufficient resources |
| `failed-readiness` | `manifests/failed-readiness` | Synced / Progressing → Degraded | Failed health checks |
| `invalid-manifest` | `manifests/invalid-manifest` | OutOfSync, sync Failed | Invalid manifests |
| `helm-render-failure` | `manifests/helm-render-failure` | Unknown, `ComparisonError` | Helm rendering failure |
| `repo-auth-failure` | (non-existent repo) | Unknown, `ComparisonError` | Repository authentication |

Resource conflicts and immutable-field failures are covered by the mock (`inventory`
fixture) because they need a sequence of commits to reproduce live.
