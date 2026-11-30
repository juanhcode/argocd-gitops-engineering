# Argo CD Accounts, RBAC and Tokens for the MCP Server

These are operator tasks performed with appropriate Argo CD admin rights, ideally
declaratively in the Git repository that manages Argo CD itself. The agent may explain
them but never performs them.

## 1. Dedicated local accounts (`argocd-cm`)

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: argocd-cm
  namespace: argocd
data:
  accounts.mcp-readonly: apiKey          # API tokens only, no UI login
  # accounts.mcp-operator: apiKey        # optional, only if a write-enabled instance is approved
```

## 2. RBAC (`argocd-rbac-cm`)

```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: argocd-rbac-cm
  namespace: argocd
data:
  policy.default: ""                     # no implicit permissions
  policy.csv: |
    # --- read-only agent, scoped to the projects it supports ---
    p, role:mcp-readonly, applications, get, payments/*, allow
    p, role:mcp-readonly, applications, get, platform/*, allow
    p, role:mcp-readonly, logs, get, payments/*, allow
    p, role:mcp-readonly, logs, get, platform/*, allow
    p, role:mcp-readonly, projects, get, payments, allow
    p, role:mcp-readonly, projects, get, platform, allow
    p, role:mcp-readonly, clusters, get, *, allow
    g, mcp-readonly, role:mcp-readonly

    # --- optional operator agent: non-production only ---
    # p, role:mcp-operator, applications, get, staging/*, allow
    # p, role:mcp-operator, applications, sync, staging/*, allow
    # p, role:mcp-operator, applications, action/apps/Deployment/restart, staging/*, allow
    # p, role:mcp-operator, logs, get, staging/*, allow
    # g, mcp-operator, role:mcp-operator
```

Notes:
- `applications, get` also covers resource trees, managed resources, events, manifests and
  listing resource actions.
- `logs, get` is a separate permission in Argo CD 2.4+.
- Avoid the built-in `role:readonly` for agents. It grants `get` on everything in every
  project.
- Check the effective permissions:
  `argocd admin settings rbac can mcp-readonly sync applications 'payments/*' --namespace argocd`
  should print `No`.

## 3. Token generation, expiry and rotation

```bash
# Generate (expires in 30 days; ID makes it revocable and attributable)
argocd account generate-token --account mcp-readonly \
  --expires-in 720h --id "kiro-$(whoami)-$(date +%Y%m%d)"

# List tokens and expiry
argocd account get --account mcp-readonly

# Revoke (on rotation, offboarding or suspected exposure)
argocd account delete-token --account mcp-readonly <token-id>
```

Rotation procedure: generate new token → update the secret store → restart Kiro (or
reconnect the MCP server) → verify with a read call → revoke old token ID.

## 4. Storing the token locally

Store the token in an OS secret store. Export it only into the environment that launches
Kiro.

```bash
# macOS Keychain (store once; the -w prompt keeps the token out of shell history)
security add-generic-password -a "$USER" -s argocd-mcp-token -w
# load (e.g. in a small wrapper script that then launches Kiro)
export ARGOCD_API_TOKEN="$(security find-generic-password -a "$USER" -s argocd-mcp-token -w)"

# Linux (libsecret)
secret-tool store --label='argocd-mcp-token' service argocd-mcp-token
export ARGOCD_API_TOKEN="$(secret-tool lookup service argocd-mcp-token)"

# 1Password CLI
export ARGOCD_API_TOKEN="$(op read 'op://Private/argocd-mcp/token')"
```

Do not put the `export` with a literal token in `~/.zshrc` or any committed file.

## 5. Multiple Argo CD instances

Use a token registry file instead of multiple env vars:

```json
[
  { "baseUrl": "https://argocd.staging.example.com", "token": "<staging-token>" },
  { "baseUrl": "https://argocd.prod.example.com",    "token": "<prod-readonly-token>" }
]
```

```bash
chmod 400 ~/.config/argocd-mcp/token-registry.json
```

Then add `"ARGOCD_TOKEN_REGISTRY_PATH": "${ARGOCD_TOKEN_REGISTRY_PATH}"` to the server's
`env`. The server fails closed at startup if the file is missing or malformed.
