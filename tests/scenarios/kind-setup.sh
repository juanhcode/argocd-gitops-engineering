#!/usr/bin/env bash
# Disposable test environment: kind cluster + Argo CD + broken-workload Applications.
#
# SAFETY: this script only ever talks to the kube context "kind-${CLUSTER}" and refuses
# to run if that context is not a kind cluster it created. It never touches other contexts.
#
# Usage:
#   tests/scenarios/kind-setup.sh up        # create cluster, install Argo CD, scenarios, read-only token
#   tests/scenarios/kind-setup.sh token     # print a fresh read-only token
#   tests/scenarios/kind-setup.sh down      # delete the cluster
#
# Env overrides:
#   CLUSTER=argocd-power-test   ARGOCD_VERSION=v3.6.3
#   REPO_URL=https://github.com/juanhcode/argocd-gitops-engineering.git   REVISION=main

set -euo pipefail

CLUSTER="${CLUSTER:-argocd-power-test}"
CTX="kind-${CLUSTER}"
ARGOCD_VERSION="${ARGOCD_VERSION:-v3.6.3}"
REPO_URL="${REPO_URL:-https://github.com/juanhcode/argocd-gitops-engineering.git}"
REVISION="${REVISION:-main}"
SCEN_PATH="tests/scenarios/manifests"

need() { command -v "$1" >/dev/null || { echo "missing required tool: $1" >&2; exit 1; }; }
k() { kubectl --context "$CTX" "$@"; }

guard() {
  kind get clusters 2>/dev/null | grep -qx "$CLUSTER" || { echo "kind cluster '$CLUSTER' not found" >&2; exit 1; }
  local server
  server="$(kubectl config view -o jsonpath="{.clusters[?(@.name==\"$CTX\")].cluster.server}")"
  [[ "$server" =~ ^https://(127\.0\.0\.1|localhost|\[::1\]): ]] || { echo "refusing: $CTX does not point at a local kind API ($server)" >&2; exit 1; }
}

app() { # name path [extra-source-yaml]
  cat <<EOF | k apply -f -
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: $1
  namespace: argocd
  labels: { scenario: "true" }
spec:
  project: default
  source:
    repoURL: ${3:-$REPO_URL}
    targetRevision: $REVISION
    path: $2
  destination:
    server: https://kubernetes.default.svc
    namespace: $1
  syncPolicy:
    automated: { prune: false, selfHeal: false }
    syncOptions: [CreateNamespace=true]
    retry: { limit: 1, backoff: { duration: 5s, maxDuration: 30s, factor: 2 } }
EOF
}

up() {
  need kind; need kubectl
  kind get clusters 2>/dev/null | grep -qx "$CLUSTER" || kind create cluster --name "$CLUSTER" --wait 120s
  guard
  k create namespace argocd --dry-run=client -o yaml | k apply -f -
  k apply -n argocd --server-side --force-conflicts \
    -f "https://raw.githubusercontent.com/argoproj/argo-cd/${ARGOCD_VERSION}/manifests/install.yaml"
  # Serve plain HTTP inside the cluster; access is only via a loopback kubectl port-forward,
  # which is itself tunnelled over the kind API server's TLS. Disposable test cluster only.
  k -n argocd patch configmap argocd-cmd-params-cm --type merge -p '{"data":{"server.insecure":"true"}}'
  k -n argocd rollout restart deploy/argocd-server
  k -n argocd rollout status deploy/argocd-server --timeout=300s
  k -n argocd rollout status statefulset/argocd-application-controller --timeout=300s

  # Read-only API account for the MCP server (mirrors the Power's recommended RBAC).
  k -n argocd patch configmap argocd-cm --type merge -p '{"data":{"accounts.mcp-readonly":"apiKey"}}'
  k -n argocd patch configmap argocd-rbac-cm --type merge -p '{"data":{"policy.default":"","policy.csv":"p, role:mcp-readonly, applications, get, */*, allow\np, role:mcp-readonly, logs, get, */*, allow\np, role:mcp-readonly, projects, get, *, allow\np, role:mcp-readonly, clusters, get, *, allow\ng, mcp-readonly, role:mcp-readonly\n"}}'

  app healthy-baseline     "$SCEN_PATH/healthy-baseline"
  app image-pull-backoff   "$SCEN_PATH/image-pull-backoff"
  app crash-loop           "$SCEN_PATH/crash-loop"
  app pending-pod          "$SCEN_PATH/pending-pod"
  app failed-readiness     "$SCEN_PATH/failed-readiness"
  app invalid-manifest     "$SCEN_PATH/invalid-manifest"
  app helm-render-failure  "$SCEN_PATH/helm-render-failure"
  app repo-auth-failure    "deploy" "https://github.com/argocd-power-test/this-repo-does-not-exist.git"

  cat <<EOF

Argo CD ${ARGOCD_VERSION} is running in kind cluster '${CLUSTER}' with 8 scenario Applications.

Next:
  kubectl --context ${CTX} -n argocd port-forward --address 127.0.0.1 svc/argocd-server 8080:80 &
  $0 token          # prints a read-only API token for the MCP server
  export ARGOCD_BASE_URL=http://127.0.0.1:8080
EOF
}

token() {
  need argocd; guard
  local pw
  pw="$(k -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d)"
  argocd login 127.0.0.1:8080 --username admin --password "$pw" --plaintext --grpc-web >/dev/null
  argocd account generate-token --account mcp-readonly --expires-in 24h --id "kind-test-$(date +%s)"
}

down() { need kind; kind delete cluster --name "$CLUSTER"; }

case "${1:-}" in
  up) up ;;
  token) token ;;
  down) down ;;
  *) echo "usage: $0 up|token|down" >&2; exit 2 ;;
esac
