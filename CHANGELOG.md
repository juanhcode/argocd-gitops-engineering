# Changelog

All notable changes to this Power are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-11-30

### Added
- Agent Plugins manifest (`plugin.json`) with activation keywords for Kiro.
- `mcp.json` integrating `argocd-mcp@0.9.0` over stdio with `MCP_READ_ONLY=true` and
  `${ARGOCD_BASE_URL}` / `${ARGOCD_API_TOKEN}` placeholders.
- Eight skills: `argocd-fundamentals`, `application-management`, `gitops-operations`,
  `deployment-troubleshooting`, `kubernetes-observability`, `eks-integration`,
  `security-and-governance`, `production-operations`.
- Verified capability matrix for all 16 upstream tools (11 read, 5 write).
- 14 troubleshooting playbooks and a mandatory diagnostic response format.
- Approval protocol, risk classification and least-privilege RBAC and token guidance.
- `scripts/validate.mjs` (static validation) and `scripts/mcp-smoke-test.mjs`
  (end-to-end MCP test against a mock Argo CD API).
- Disposable kind scenarios, behavioural prompt scenarios, and full documentation.

[Unreleased]: https://github.com/juanhcode/argocd-gitops-engineering/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/juanhcode/argocd-gitops-engineering/releases/tag/v1.0.0
