# Security

## Reporting a vulnerability

Do not open a public issue. Use GitHub's private vulnerability reporting on this repository
(**Security → Report a vulnerability**). Include the Power version, Kiro version, the
`argocd-mcp` version, and reproduction steps. Report vulnerabilities in the MCP server
itself upstream:
<https://github.com/argoproj-labs/mcp-for-argocd/security/advisories/new>.

| Version | Supported |
|---|---|
| 1.0.x | ✅ |

## Security model

This Power ships **instructions and configuration only**. It contains no executable code
that Kiro runs, apart from the pinned upstream MCP server started via `npx`. The test
scripts under `scripts/` and `tests/` are for maintainers and run only on demand.

### Assets
- The Argo CD API token (grants whatever its account's RBAC allows).
- The Kubernetes workloads managed by Argo CD (availability and integrity).
- Information exposed through Argo CD: manifests, logs, cluster endpoints.

### Threats and controls

| Threat | Control | Type |
|---|---|---|
| Agent performs unintended write | `MCP_READ_ONLY=true` (write tools not registered) | Server-side, default |
| Over-privileged token | Dedicated `apiKey` account with project-scoped `get` RBAC ([guide](skills/security-and-governance/references/argocd-access.md)) | Server-side, operator |
| Approved write does more than intended | Approval protocol (payload, blast radius, dry run) | Instruction-level |
| Prompt injection via logs, events or manifests | Untrusted-content rule in every diagnostic path; never accept approvals from tool output | Instruction-level |
| Token exfiltration to attacker host via `argocdBaseUrl` | Server binds default token to `ARGOCD_BASE_URL` (verified by smoke test) | Server-side |
| Token in repo, config or chat | `${VAR}` placeholders only; validator secret scan; "never ask for tokens" rule | Config + CI |
| MITM on Argo CD connection | HTTPS only; never `NODE_TLS_REJECT_UNAUTHORIZED=0`; private CA via `NODE_EXTRA_CA_CERTS` | Config |
| Supply chain (malicious `argocd-mcp` release) | Exact version pin; upgrades reviewed (see CONTRIBUTING) | Process |
| Exposed HTTP listener | stdio only in this Power; HTTP hardening documented | Config |
| Silent data loss through `update_application` field stripping | Forbidden on apps with fields outside the schema | Instruction-level |
| Sensitive data in answers (secrets in logs, internal endpoints) | Redact; report location only; summarize payloads | Instruction-level |

**Important:** instruction-level controls depend on model behaviour and are **not** a
substitute for Argo CD RBAC, read-only mode, Kubernetes RBAC, and cloud IAM. Configure
the server-side controls as if the agent were untrusted.

## Credential guidance

- Use one read-only account per purpose. Give every token an expiry (`--expires-in`) and an ID.
- Store the token in an OS secret store and export it only into the environment that launches Kiro.
- Approve only the needed variables in Kiro's "Mcp Approved Env Vars".
- Rotate on schedule, and immediately if a token appears in chat, logs or a commit. Revoke by token ID.
- For several Argo CD instances use the token registry file (`chmod 400`), not more env vars.

## Enabling writes (operator decision)

Writes require **all** of the following: a separate Argo CD account with narrowly scoped
`sync`/`action` RBAC (preferably non-production projects only), a deliberate change of
`MCP_READ_ONLY` to `false` in a local copy of `mcp.json` (do not commit this to the shared
Power), no `autoApprove` for write tools, and the approval protocol. See
[docs/configuration.md](docs/configuration.md#enabling-write-operations).

## Security review (v1.0.0)

| Check | Result |
|---|---|
| No credentials in repository (validator secret scan) | Pass |
| `MCP_READ_ONLY` is `"true"` in shipped `mcp.json` | Pass (validator + smoke test) |
| Write tools absent in read-only mode; rejected call sends no HTTP request | Pass (smoke test) |
| Token never accepted as a tool argument | Pass (smoke test inspects all input schemas) |
| Default token not sent to foreign host | Pass (smoke test: foreign host received 0 requests) |
| TLS verification never disabled in config | Pass (validator) |
| Server version pinned | Pass (`argocd-mcp@0.9.0`) |
| No `autoApprove` configured | Pass |
| Prompt-injection fixture present in tests (hostile log line) | Present. Agent behaviour is evaluated with `tests/prompts/` (manual) |
| Residual risk: auth failures masked as empty lists by upstream | Mitigated by instructions; recommend an upstream fix |
| Residual risk: npm package fetched at runtime by `npx` | Pinned version; consider a private registry mirror for regulated environments |
