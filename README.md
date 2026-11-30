![Argo CD GitOps Engineering, a community Kiro Power](assets/banner.png)

# Argo CD GitOps Engineering — Kiro Power

A Kiro Power that turns Kiro into a careful **GitOps engineer for Argo CD**. It inspects
Argo CD environments, diagnoses OutOfSync and Degraded applications from evidence, explains
Kubernetes workload health, and runs operational actions only with explicit human
approval.

It packages eight focused Skills with the official
[Argo CD MCP server](https://github.com/argoproj-labs/mcp-for-argocd) (`argocd-mcp`), in the
[Agent Plugins](https://agent-plugins.org/) format that Kiro Powers use.

> **Not affiliated:** this is a community project. It is not affiliated with, endorsed by
> or supported by the Argo Project, the CNCF, Akuity, Amazon Web Services or Kiro. "Argo",
> "Argo CD", "Amazon EKS" and "Kiro" are trademarks of their respective owners.

## What you get

| | |
|---|---|
| **Read-only by default** | `MCP_READ_ONLY=true`, so the 5 write tools are not even registered |
| **Evidence-first diagnostics** | 15 structured troubleshooting playbooks that separate *observed*, *inferred* and *unknown* |
| **Honest boundaries** | Says what the Argo CD API cannot see (nodes, AWS, previous logs) and how to get it |
| **Approval-gated writes** | A mandatory approval protocol, risk levels and change records |
| **Verified tool inventory** | A capability matrix checked against `argocd-mcp@0.9.0` source and live behaviour |
| **Reproducible tests** | Static validator, plus an MCP smoke test against a local mock Argo CD API (no cluster needed) |

## Skills

| Skill | Responsibility |
|---|---|
| `argocd-fundamentals` | GitOps mental model, status vocabulary, tool-result pitfalls, **response format**, routing |
| `application-management` | List and inspect apps, AppProjects, clusters; gated create, update and delete |
| `gitops-operations` | Sync policy, prune, self-heal, waves, hooks, rollback, promotion, Helm, Kustomize, ApplicationSets |
| `deployment-troubleshooting` | Universal 8-step diagnostic workflow plus 15 scenario playbooks |
| `kubernetes-observability` | Resource trees, events, logs, per-kind health interpretation |
| `eks-integration` | EKS connectivity, IAM, access entries, ECR, VPC CNI, node groups (read-only AWS checks) |
| `security-and-governance` | Approval protocol, risk levels, least-privilege RBAC, tokens, TLS, prompt injection |
| `production-operations` | Pre-change readiness, controlled sync, verification, incident triage, change records |

## Quick start

**Prerequisites:** Kiro IDE with Powers support, Node.js ≥ 18 (for `npx`), network access
from your machine to Argo CD over HTTPS, and an Argo CD API token for a **read-only**
account (see [docs/configuration.md](docs/configuration.md)).

1. Provide credentials through environment variables, never in files:
   ```bash
   export ARGOCD_BASE_URL="https://argocd.example.com"
   export ARGOCD_API_TOKEN="$(security find-generic-password -a "$USER" -s argocd-mcp-token -w)"  # macOS Keychain
   ```
   Launch Kiro from that environment, and approve `ARGOCD_BASE_URL` and `ARGOCD_API_TOKEN`
   in Kiro settings → **Mcp Approved Env Vars**.
2. Install the Power: Kiro → **Powers** panel → **Add Custom Power** →
   **Import power from a repository URL** →
   `https://github.com/juanhcode/argocd-gitops-engineering`. Or use
   **Import power from a folder** with a local clone.
3. Ask: *"List my Argo CD applications that are not healthy."*

Full guide: [docs/installation.md](docs/installation.md).

## Example prompts

- "Give me a health summary of all Argo CD applications, grouped by cluster."
- "Why is `payments-api` Degraded? Follow the troubleshooting workflow."
- "`orders-worker` is in CrashLoopBackOff. What do the logs and events show?"
- "Is anything blocking syncs for the `payments` project right now?"
- "Review the sync policy of `inventory` and recommend improvements."
- "Plan a production sync of `reports`: readiness checklist, dry run, rollback plan."
- "Our EKS cluster shows a failed connection in Argo CD. What should I check on the AWS side?"

More, with expected behaviour: [docs/usage-examples.md](docs/usage-examples.md).

## Repository layout

```
.
├── plugin.json                 # Agent Plugins manifest (Kiro Power metadata + activation keywords)
├── mcp.json                    # argocd-mcp@0.9.0 over stdio, read-only, env placeholders
├── skills/                     # 8 Agent Skills (SKILL.md + references/)
├── scripts/
│   ├── validate.mjs            # static validation (manifests, skills, links, tools, secrets)
│   └── mcp-smoke-test.mjs      # MCP end-to-end test against the mock Argo CD API
├── tests/
│   ├── mock-argocd/            # dependency-free mock Argo CD REST API + failure fixtures
│   ├── scenarios/              # broken workloads for a disposable kind cluster
│   └── prompts/                # behavioural evaluation scenarios (incl. approval & injection)
├── docs/                       # installation, configuration, troubleshooting, usage, validation
├── ARCHITECTURE.md  SECURITY.md  CONTRIBUTING.md  CHANGELOG.md  LICENSE
```

## Validate

```bash
node scripts/validate.mjs        # static checks, offline
node scripts/mcp-smoke-test.mjs  # starts argocd-mcp against a local mock (needs npx the first time)
```

Neither script contacts a real Argo CD instance.

## Limitations (summary)

- Capabilities are those of `argocd-mcp@0.9.0`. There is no rollback, refresh, terminate,
  diff, ApplicationSet, repository or kubectl-level tool. Logs are the last 100 lines of
  the current container only.
- No direct AWS or kubectl access. EKS findings are hypotheses until confirmed with the
  read-only commands the Power provides.
- `update_application` strips fields outside the server's narrow schema (Helm, Kustomize,
  multi-source, ignoreDifferences). The Power forbids using it on such apps.
- Instruction-level approval is advisory. Enforce real limits with Argo CD RBAC and
  read-only mode.

Details: [ARCHITECTURE.md](ARCHITECTURE.md#limitations).

## Support

- Questions, bugs and feature requests:
  [GitHub Issues](https://github.com/juanhcode/argocd-gitops-engineering/issues)
- Security vulnerabilities: private reporting as described in [SECURITY.md](SECURITY.md)
- Maintainer: [@juanhcode](https://github.com/juanhcode)

## Privacy

The Power collects no data and has no telemetry. Credentials stay in your environment and
are sent only to your Argo CD instance. Full policy: [PRIVACY.md](PRIVACY.md).

## License

[Apache-2.0](LICENSE). Contributions welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).
