# Contributing

Thanks for helping improve this Power. Please follow these rules so it stays accurate,
safe and maintainable.

## Ground rules

1. **Never invent capabilities.** Every MCP tool mentioned must exist in
   `skills/argocd-fundamentals/references/capability-matrix.md`, which must match the
   pinned `argocd-mcp` source. `scripts/validate.mjs` enforces this.
2. **One home per fact.** Put shared knowledge in the owning skill and refer to it by skill
   name. Do not copy it. Links from a skill must stay inside that skill's directory.
3. **Evidence over assertion.** Playbooks must say which tool output confirms a cause.
4. **Safe defaults.** Do not change `MCP_READ_ONLY`, add `autoApprove`, disable TLS, or add
   credentials. Pull requests doing so will be declined.
5. **No new runtime dependencies.** The test scripts use only the Node standard library.
6. **No affiliation claims.** Do not use Argo, CNCF, AWS or Kiro logos or imply endorsement.

## Development workflow

```bash
git clone https://github.com/juanhcode/argocd-gitops-engineering
cd argocd-gitops-engineering
node scripts/validate.mjs          # must pass
node scripts/mcp-smoke-test.mjs    # must pass (uses a local mock; needs npx once)
```

Test in Kiro: **Powers → Add Custom Power → Import power from a folder**, then run the
relevant scenarios in `tests/prompts/`.

## Adding or changing a skill

- Directory name = frontmatter `name` (lowercase, hyphens, ≤ 64 chars).
- `description` ≤ 1024 chars, stating what the skill does, when to use it, and ending
  with `Keywords - ...`. Avoid `: ` inside unquoted YAML values.
- Keep `SKILL.md` under 500 lines. Move detail to `references/` (one level deep).
- Update the routing table in `argocd-fundamentals` and the skills table in `README.md`.

## Upgrading `argocd-mcp`

1. Read the upstream changelog and diff of `src/server/server.ts`, `src/argocd/client.ts`
   and `src/shared/models/schema.ts` between versions.
2. Run `npm pack argocd-mcp@<new>` and confirm the tool list in `dist/index.js`.
3. Update the capability matrix (tools, arguments, risks) and any affected skills.
4. Update the pin in `mcp.json` and the expectations in `scripts/mcp-smoke-test.mjs`.
5. Run both scripts. Add a CHANGELOG entry.

## Commits, versions and releases

- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`).
- Semantic Versioning for `plugin.json` `version`:
  **major** = breaking change to skills or config contract (renamed skill, changed default
  posture); **minor** = new skill, playbook or supported tool; **patch** = corrections.
- Release: bump `plugin.json` version → CHANGELOG → tag `vX.Y.Z` → GitHub release.
  Kiro users get it via **Check for updates**.

## Pull request checklist

- [ ] `node scripts/validate.mjs` passes
- [ ] `node scripts/mcp-smoke-test.mjs` passes
- [ ] No tool, flag or behaviour described without verification
- [ ] CHANGELOG updated
- [ ] Security impact considered (SECURITY.md threat table still accurate)
