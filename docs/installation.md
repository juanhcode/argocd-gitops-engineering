# Installation Guide

## Prerequisites

| Requirement | Notes |
|---|---|
| Kiro IDE with Powers | Agent Plugins (`plugin.json`) powers are read by recent Kiro IDE versions. GitLab URL import needs Kiro IDE ≥ 1.4.236 |
| Node.js ≥ 18 with `npx` on `PATH` | Kiro starts the MCP server with `npx -y argocd-mcp@0.9.0 stdio` |
| npm registry access | Needed the first time, to download `argocd-mcp`. Use your registry mirror if required |
| HTTPS access to the Argo CD API | From the machine running Kiro. Use a VPN or `kubectl port-forward` for private instances |
| Argo CD API token | For a dedicated **read-only** account. See [configuration.md](configuration.md#1-create-a-read-only-argo-cd-account) |

## 1. Prepare credentials

Create the account and token (operator task):
[configuration.md § 1–2](configuration.md#1-create-a-read-only-argo-cd-account).

Export the variables into the environment Kiro is launched from:

```bash
export ARGOCD_BASE_URL="https://argocd.example.com"
export ARGOCD_API_TOKEN="$(security find-generic-password -a "$USER" -s argocd-mcp-token -w)"   # macOS
# Linux: export ARGOCD_API_TOKEN="$(secret-tool lookup service argocd-mcp-token)"
# then start Kiro from this same shell so it inherits the variables
```

Then, in Kiro settings, add `ARGOCD_BASE_URL` and `ARGOCD_API_TOKEN` to
**Mcp Approved Env Vars**. Kiro only expands approved variables and warns about
unapproved ones.

## 2. Install the Power

**From GitHub (public repository):**
Kiro → **Powers** panel → **Add Custom Power** → **Import power from a repository URL** →
`https://github.com/juanhcode/argocd-gitops-engineering` → **Install**.

**From a local folder (private forks, development):**
```bash
git clone https://github.com/juanhcode/argocd-gitops-engineering
```
Kiro → **Powers** → **Add Custom Power** → **Import power from a folder** → select the
folder that contains `plugin.json` → **Install**.

Kiro manages Agent Plugins MCP servers internally. They are not added to
`~/.kiro/settings/mcp.json`, and they start and stop with the Power. Server names are
namespaced by Kiro, for example `power-argocd-gitops-engineering-argocd`.

## 3. Verify

1. In a Kiro chat: *"Using Argo CD, list my applications."* The Power should activate on
   the `argocd` keyword.
2. Expected: a summary of applications. If you get **zero applications**, the Power will
   check for an authentication error. Follow [troubleshooting.md](troubleshooting.md).
3. Ask: *"Sync guestbook."* Expected: the agent explains that write tools are disabled
   (read-only mode) and offers a Git change or CLI command for a human. **No sync happens.**

## 4. Update and uninstall

- Update: **Powers** panel → select the Power → **Check for updates** → **Install updates**.
- Uninstall: **Powers** panel → **Uninstall**, or `kiro-cli powers uninstall argocd-gitops-engineering`.
  Then revoke the API token if it is no longer needed.

## Optional: run the maintainer tests before installing

```bash
node scripts/validate.mjs
node scripts/mcp-smoke-test.mjs
```
