# Troubleshooting the Power

This page covers problems with the Power and MCP server. To diagnose Argo CD
applications, just ask Kiro; the `deployment-troubleshooting` skill handles that.

| Symptom | Cause | Fix |
|---|---|---|
| Power never activates | Prompt lacks activation keywords | Mention "Argo CD", "argocd" or "GitOps", or open the Power from the Powers panel |
| Kiro warns about unapproved environment variables | `ARGOCD_BASE_URL`/`ARGOCD_API_TOKEN` not in **Mcp Approved Env Vars** | Approve them in Kiro settings |
| Tools fail with `Missing required ArgoCD base URL` | `ARGOCD_BASE_URL` empty in Kiro's environment | Export it in the shell that launches Kiro; restart Kiro |
| **Zero applications listed** although apps exist | Invalid or expired token, or RBAC hides apps. `list_applications` masks 401 errors as an empty list (upstream behaviour) | Ask Kiro to `get_application` a known app: `code: 16` means bad token (regenerate); `code: 7` means RBAC (adjust policy) |
| Results contain `"code": 16` | Token invalid, expired or revoked | `argocd account get --account mcp-readonly`; generate a new token |
| Results contain `"code": 7` / `permission denied` | Account lacks RBAC for that project or resource | Extend `policy.csv` (least privilege) |
| `fetch failed` / timeouts | No network path, DNS, proxy, or VPN off | `curl -sS -o /dev/null -w '%{http_code}\n' "$ARGOCD_BASE_URL/api/version"` should print `200` |
| `unable to verify the first certificate` / `self-signed certificate` | Private CA | `NODE_EXTRA_CA_CERTS` ([configuration.md](configuration.md#3-private-ca--self-signed-certificates)). Never disable TLS |
| `Missing required ArgoCD API token for base URL "..."` | Call targeted a non-default host with no registry token | Expected security behaviour. Add the host to the token registry if intended |
| `npx` hangs or fails on first start | npm registry not reachable | Configure an npm mirror/proxy, or pre-fetch with `npm cache add argocd-mcp@0.9.0` |
| `command not found: npx` | Node not on Kiro's `PATH` (common with nvm or GUI launch) | Launch Kiro from a shell where `npx` works, or install Node system-wide |
| Agent says sync/create/delete is unavailable | Read-only mode (by design) | See [configuration.md § Enabling write operations](configuration.md#enabling-write-operations) |
| Server reports version `0.0.0` | Upstream package metadata | Cosmetic. The pinned package is `0.9.0` (see `mcp.json`) |
| Logs look incomplete for crashing pods | MCP returns the last 100 lines of the current container only | Use `kubectl logs --previous --tail=200` |

## Manual server check (outside Kiro)

```bash
export MCP_READ_ONLY=true   # plus ARGOCD_BASE_URL / ARGOCD_API_TOKEN already exported
printf '%s\n' \
 '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"manual","version":"1"}}}' \
 '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
 '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
 | npx -y argocd-mcp@0.9.0 stdio 2>/dev/null | head -c 2000
```

Expected: an `initialize` result and a `tools/list` with 11 tools. Server logs go to
stderr.
