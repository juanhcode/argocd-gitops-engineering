# Architecture

## 1. Components

```
┌──────────────────────────── Kiro ────────────────────────────┐
│  Power: argocd-gitops-engineering                            │
│   plugin.json ── keywords → activation                       │
│   skills/ (8)  ── instructions + references (progressive)    │
│   mcp.json     ── spawns MCP server (stdio child process)    │
└───────────────┬──────────────────────────────────────────────┘
                │ JSON-RPC over stdio (no network listener)
┌───────────────▼──────────────┐
│ argocd-mcp@0.9.0             │  MCP_READ_ONLY=true → 11 read tools
│ (argoproj-labs/mcp-for-argocd)│  token from env, bound to ARGOCD_BASE_URL
└───────────────┬──────────────┘
                │ HTTPS, Bearer <ARGOCD_API_TOKEN>
┌───────────────▼──────────────┐      ┌─────────────────────┐
│ Argo CD API server           │─────▶│ Git / Helm / OCI    │ desired state
│ (RBAC enforced here)         │      └─────────────────────┘
└───────────────┬──────────────┘
                │ Argo CD's own cluster credentials
┌───────────────▼──────────────┐
│ Kubernetes clusters (e.g. EKS) │ live state
└──────────────────────────────┘

Not reachable from this Power: AWS APIs, kubectl, Git hosting, CI, metrics.
```

## 2. Packaging format

- **Agent Plugins 1.0.0**, the format Kiro documents for Powers: `plugin.json` at the
  root, `mcp.json` at the root, and `skills/<name>/SKILL.md`. Components are discovered
  from these fixed locations. `plugin.json` has no fields that list skills or servers.
- `plugin.json` contains the fields the Agent Plugins schema allows (closed schema) plus
  all fields Kiro marks as required: `version`, `description`, `author`, `keywords`.
- Skills follow the Agent Skills spec. Each `name` matches its directory, the description
  is at most 1024 characters, the body stays under 500 lines, and references sit one level
  deep.

### Environment placeholders: a deliberate Kiro-specific choice

`mcp.json` uses `${ARGOCD_BASE_URL}` and `${ARGOCD_API_TOKEN}`. **Kiro** expands `${VAR}`
from the environment for user-approved variables, as its own Power examples do. The
**generic Agent Plugins 1.0.0 spec** only expands `${PLUGIN_ROOT}` and `${PLUGIN_DATA}`, and
leaves other placeholders literal. In a strictly spec-conformant non-Kiro client the
server would receive the literal string `${ARGOCD_API_TOKEN}`. Argo CD would then reject
it (fail-closed, with no credential exposure). This trade-off is accepted because the
requirements say Kiro, and placeholders are the only way to avoid hardcoding credentials
in this format.

## 3. Skill design

| Principle | Implementation |
|---|---|
| Single responsibility | One skill per domain (see the table in README) |
| No duplicated documentation | Shared concepts live once: the capability matrix and response format are in `argocd-fundamentals`. Other skills refer to skills **by name**, not by cross-directory file links, so each skill stays self-contained (enforced by `validate.mjs`) |
| Progressive disclosure | SKILL.md is the workflow (≤ about 160 lines). Detailed playbooks and tables live in `references/` and load only when needed |
| Activation | `plugin.json` keywords activate the Power. Each skill's `description` ends with its own `Keywords -` list for skill-level selection |
| Evidence discipline | Observed / Inferred / Unknown labelling, plus a mandatory 10-field response format |
| Safety in instructions *and* configuration | Read-only server mode, approval protocol, risk levels; validator enforces config invariants |

Skill dependency graph (all depend on fundamentals; no cycles that matter):

```
argocd-fundamentals ◀── every skill
deployment-troubleshooting ──▶ kubernetes-observability, eks-integration, gitops-operations
application-management / gitops-operations / production-operations ──▶ security-and-governance
```

## 4. Key decisions

| # | Decision | Rationale |
|---|---|---|
| D1 | Use the official `argocd-mcp`; build **no** custom tools | The requirement is to avoid re-implementing provided tools. Custom tooling would widen the attack surface and the maintenance burden |
| D2 | Pin `argocd-mcp@0.9.0` (not `@latest`) | Reproducible tool inventory; supply-chain safety. Upgrades are deliberate (see CONTRIBUTING) |
| D3 | `MCP_READ_ONLY=true` in shipped config | Write tools are removed server-side, which is stronger than any instruction |
| D4 | stdio transport | No network listener, no inbound auth problem. HTTP transport is documented for operators only |
| D5 | Capability matrix as the single source of truth, machine-checked | `validate.mjs` fails if any Markdown references a tool not in the matrix, which prevents invented capabilities |
| D6 | Mock Argo CD API for tests | Repeatable, offline, safe. Exercises real server binary and real `mcp.json` |
| D7 | Prefer Git changes over API mutation in all guidance | GitOps correctness. API writes cause drift and may be reverted by parents or self-heal |
| D8 | No `autoApprove` in `mcp.json` | Keeps Kiro's per-call confirmation as an additional layer |

## 5. Verified server behaviour that shaped the Skills

From `scripts/mcp-smoke-test.mjs` against `argocd-mcp@0.9.0`:

| Behaviour | Consequence in Skills |
|---|---|
| Argo CD HTTP errors return `isError: false` with `{code, error}` body | Fundamentals §4: always check `code` |
| Bad token makes `list_applications` return an empty list | Never conclude "no apps" from an empty list |
| `update_application` strips fields outside its schema | Forbidden on Helm, Kustomize, multi-source or ignoreDifferences apps |
| Logs fixed at `tailLines=100`, `follow=false`, no `previous` | CrashLoop playbook asks for `kubectl logs --previous` |
| Default token is never sent to a non-default `argocdBaseUrl` | Documented as a security property |
| No MCP safety annotations (`destructiveHint`) in 0.9.0 | Approval must come from Power rules and Kiro confirmation, not client heuristics |
| Server reports version `0.0.0` in `serverInfo` | Cosmetic; documented in troubleshooting |

## Limitations

1. **Tool surface** is limited to the 16 tools of `argocd-mcp@0.9.0`. Missing: rollback,
   refresh, terminate operation, diff, ApplicationSets, repositories, projects list,
   accounts, settings.
2. **Logs:** last 100 lines, current container only, no time filter.
3. **Visibility:** only Argo CD-managed resources and their children. No nodes,
   cluster-wide events or metrics.
4. **No AWS, kubectl or Git access.** EKS and cloud causes remain hypotheses until the user
   supplies command output or adds a separate integration.
5. **Write schema:** `create_application` and `update_application` cannot express Helm,
   Kustomize, multi-source or ignoreDifferences.
6. **Approval is instruction-level.** It reduces risk but is not an authorization
   control. Argo CD RBAC and read-only mode are the real controls.
7. **Placeholder portability:** `${VAR}` expansion is Kiro behaviour, not generic Agent
   Plugins behaviour (see §2).
8. **Activation matching:** Kiro does not document its keyword matching algorithm.
   Keywords were chosen to be specific to Argo CD and GitOps.
