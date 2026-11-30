# Configuration Guide

## Shipped configuration (`mcp.json`)

```json
{
  "$schema": "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
  "mcpServers": {
    "argocd": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "argocd-mcp@0.9.0", "stdio"],
      "env": {
        "ARGOCD_BASE_URL": "${ARGOCD_BASE_URL}",
        "ARGOCD_API_TOKEN": "${ARGOCD_API_TOKEN}",
        "MCP_READ_ONLY": "true"
      }
    }
  }
}
```

| Variable | Required | Secret | Purpose |
|---|---|---|---|
| `ARGOCD_BASE_URL` | Yes | No | Default Argo CD URL, e.g. `https://argocd.example.com` (no trailing `/api`) |
| `ARGOCD_API_TOKEN` | Yes | **Yes** | Token of a dedicated Argo CD account. Sent only to `ARGOCD_BASE_URL` |
| `MCP_READ_ONLY` | Shipped as `true` | No | `true` registers only the 11 read tools |
| `ARGOCD_TOKEN_REGISTRY_PATH` | Optional | Path only | JSON file mapping extra base URLs to tokens (multi-instance) |
| `NODE_EXTRA_CA_CERTS` | Optional | No | PEM bundle for Argo CD behind a private CA |

`${VAR}` placeholders are expanded by Kiro from its environment, for approved variables
only. Never replace them with literal values in a file you might commit.

## 1. Create a read-only Argo CD account

Declaratively, in the repository that manages Argo CD:

- `argocd-cm`: `accounts.mcp-readonly: apiKey`
- `argocd-rbac-cm`: project-scoped `get` on applications, logs, projects and clusters.

Full YAML and verification commands:
[skills/security-and-governance/references/argocd-access.md](../skills/security-and-governance/references/argocd-access.md).

## 2. Generate a token with an expiry

```bash
argocd login argocd.example.com --sso          # as an operator with account admin rights
argocd account generate-token --account mcp-readonly --expires-in 720h --id "kiro-$(whoami)-$(date +%Y%m%d)"
```

Store it in your OS secret store (Keychain, libsecret, 1Password) and never in a file in
this repository. Rotation and revocation steps are in the same reference.

## 3. Private CA / self-signed certificates

Do **not** use `NODE_TLS_REJECT_UNAUTHORIZED=0`. Instead, add the CA to a local copy of
the server env:

```json
"NODE_EXTRA_CA_CERTS": "/Users/you/.config/argocd-mcp/corp-ca.pem"
```

## 4. Private Argo CD (no direct network path)

```bash
kubectl -n argocd port-forward svc/argocd-server 8443:443
export ARGOCD_BASE_URL="https://localhost:8443"
```
The Argo CD server certificate will not match `localhost`. Use a VPN or internal DNS
name with a trusted certificate, or add the issuing CA via `NODE_EXTRA_CA_CERTS`.

## 5. Multiple Argo CD instances

Add `"ARGOCD_TOKEN_REGISTRY_PATH": "${ARGOCD_TOKEN_REGISTRY_PATH}"` to `env`, approve
the variable in Kiro, and create the registry file with `chmod 400`. The agent can then
target a registered instance with the per-call `argocdBaseUrl` argument. Unregistered
hosts are refused before any request is sent.

## Enabling write operations

Only do this deliberately, in a **local copy** of the Power (do not commit it to the shared
repository):

1. Create a separate account (for example `mcp-operator`) with narrowly scoped RBAC: `sync`
   and specific `action/...` permissions, preferably on non-production projects only.
2. In the local `mcp.json`, set `"MCP_READ_ONLY": "false"` and point `ARGOCD_API_TOKEN` at
   the operator token, for example via a differently named approved variable.
3. Do **not** add `autoApprove` for write tools.
4. The Power's approval protocol then applies to every write
   (`security-and-governance`).

Consider running two Powers or servers side by side: the shared read-only one for
everyday use, and a local write-enabled one used only when needed.

## Kiro-specific notes

- Agent Plugins servers are namespaced by Kiro and managed with the Power, not in
  `~/.kiro/settings/mcp.json`.
- Kiro CLI accepts `timeout` and `timeoutMs` per server. Large instances may need a longer
  timeout for `list_applications`. Add it in a local copy only. It is not part of the Agent
  Plugins schema, so the shared file omits it.
