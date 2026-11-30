# Privacy Policy

_Last updated: 2026-11-30_

This policy covers the **Argo CD GitOps Engineering** Kiro Power (this repository). It is a
community project maintained by an individual, not by a company.

## What the Power collects

**Nothing.** The Power is made of instructions (Skills) and configuration (`plugin.json`,
`mcp.json`). It has no telemetry, analytics, tracking or backend service, and the maintainer
receives no data from your use of it.

## Where your data goes when you use it

When you use the Power in Kiro, data moves between components you configure and control:

| Data | Path | Controlled by |
|---|---|---|
| `ARGOCD_BASE_URL`, `ARGOCD_API_TOKEN` | Your environment → the local `argocd-mcp` process → **your** Argo CD API over HTTPS | You |
| Argo CD responses (application state, manifests, events, container logs, cluster endpoints) | Your Argo CD → local `argocd-mcp` → Kiro | You / Kiro |
| Prompts and tool results | Kiro → the AI model provider Kiro uses | Kiro, under [Kiro's privacy terms](https://kiro.dev/) |
| The `argocd-mcp` package | Downloaded from the npm registry by `npx` on first run | npm |

The credentials are only read from environment variables. The Power never asks you to put a
token in a file or in chat, and the pinned MCP server only sends the default token to
`ARGOCD_BASE_URL`.

Tool results can contain sensitive information, such as internal hostnames or secrets
printed to logs. The Skills tell the agent to redact or summarize such content, but that is
an instruction to a model and not a guarantee. Use a least-privilege, read-only Argo CD
account to limit what can be read.

## Third parties

- Kiro and its model providers: see Kiro's own terms and privacy notice.
- [argocd-mcp](https://github.com/argoproj-labs/mcp-for-argocd) (Argo Project Labs, Apache-2.0).
- GitHub hosts this repository. Opening an issue is subject to GitHub's privacy statement.

## Contact

Questions about this policy: open an issue at
<https://github.com/juanhcode/argocd-gitops-engineering/issues>.
