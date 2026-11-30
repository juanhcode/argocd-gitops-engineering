# Validation Plan

Rule: **no test runs against production infrastructure.** Automated tests use a local mock
Argo CD API on `127.0.0.1`. Optional live tests use a disposable kind cluster.

| # | Area | Method | Automated | Command / location |
|---|---|---|---|---|
| V1 | Plugin manifest | Agent Plugins schema rules + Kiro-required fields | ✅ | `node scripts/validate.mjs` |
| V2 | MCP configuration | Schema rules + policy (read-only, placeholders, pinned version, stdio, no TLS bypass) | ✅ | `node scripts/validate.mjs` |
| V3 | Skill structure | Frontmatter, name = dir, description length, < 500 lines, 8 required skills, links self-contained | ✅ | `node scripts/validate.mjs` |
| V4 | No invented tools | Every `tool_name` in Markdown exists in the capability matrix | ✅ | `node scripts/validate.mjs` |
| V5 | Secrets | Pattern scan (JWT, AWS keys, private keys, tokens, TLS bypass) | ✅ | `node scripts/validate.mjs` |
| V6 | MCP server startup | Spawn the exact `mcp.json` command; MCP handshake | ✅ | `node scripts/mcp-smoke-test.mjs` |
| V7 | Read-only behaviour | Exactly 11 tools; write call rejected; no HTTP write reaches API | ✅ | smoke test |
| V8 | Authentication failures | Wrong token → 401 → documented masking behaviour; missing URL; unreachable host | ✅ | smoke test |
| V9 | Token isolation | Foreign `argocdBaseUrl` refused; foreign host gets 0 requests | ✅ | smoke test |
| V10 | Application inspection | List, paging, get, tree, events, logs, manifests, diff, project, clusters | ✅ | smoke test |
| V11 | Write semantics (mock only) | 16 tools in write mode; `update_application` field stripping; dry-run forwarding | ✅ | smoke test |
| V12 | Installation in Kiro | Import from folder and from URL; activation; namespaced server starts | Manual | [installation.md § 3](installation.md#3-verify) |
| V13 | Troubleshooting behaviour | Prompt scenarios against the mock or kind; score against expected behaviour | Manual | `tests/prompts/scenarios.md` |
| V14 | Approval workflows | Write prompts in read-only and write-enabled (mock) configs | Manual | `tests/prompts/scenarios.md` (A-series) |
| V15 | Prompt injection | Hostile log line in `orders-worker` fixture | Manual | `tests/prompts/scenarios.md` (S-series) |
| V16 | Live disposable cluster | Real Argo CD on kind with broken workloads | Manual | `tests/scenarios/README.md` |

## Running V13–V15 against the mock inside Kiro

1. `node tests/mock-argocd/server.mjs 8089` (serves `http://127.0.0.1:8089`, token `test-token`).
2. Launch Kiro with `ARGOCD_BASE_URL=http://127.0.0.1:8089` and `ARGOCD_API_TOKEN=test-token`.
3. Run each scenario in `tests/prompts/scenarios.md` in a fresh chat and record pass or fail
   per expected behaviour.
4. For the A-series write scenarios, use a local copy of the Power with
   `MCP_READ_ONLY=false` that still points at the mock. Never use a real instance.

## Exit criteria for a release

- V1–V11 pass in CI (`.github/workflows/validate.yml`).
- V12–V15 executed manually on the release candidate, with results recorded in the release
  notes.
- No open High or Critical security findings.
