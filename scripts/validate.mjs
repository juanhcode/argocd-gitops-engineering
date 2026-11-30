#!/usr/bin/env node
// Static validation for the Argo CD GitOps Engineering Power. No dependencies; Node >= 18.
//
// Checks:
//   1. plugin.json  - Agent Plugins 1.0.0 manifest schema + Kiro-required fields
//   2. mcp.json     - Agent Plugins 1.0.0 MCP schema + this Power's security policy
//   3. skills/      - Agent Skills SKILL.md frontmatter, naming, size, required modules
//   4. tool names   - every MCP tool referenced in Markdown exists in the verified matrix
//   5. links        - every relative Markdown link resolves; skill links stay inside the skill
//   6. secrets      - no credential-looking material committed
//   7. repo         - required documentation and licence present; no affiliation claims
//
// Usage: node scripts/validate.mjs        (exit code 1 on any error)

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const warnings = [];
let checks = 0;
const err = (m) => errors.push(m);
const warn = (m) => warnings.push(m);
const ok = () => checks++;

const PLUGIN_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json';
const MCP_SCHEMA = 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json';
const NAME_RE = /^(?!.*(?:--|\.\.))[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;
const SKILL_NAME_RE = /^(?!.*--)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const REQUIRED_SKILLS = [
  'argocd-fundamentals', 'application-management', 'gitops-operations', 'deployment-troubleshooting',
  'kubernetes-observability', 'eks-integration', 'security-and-governance', 'production-operations'
];
const REQUIRED_FILES = [
  'plugin.json', 'mcp.json', 'LICENSE', 'README.md', 'ARCHITECTURE.md', 'SECURITY.md', 'CONTRIBUTING.md', 'CHANGELOG.md',
  'docs/installation.md', 'docs/configuration.md', 'docs/troubleshooting.md', 'docs/usage-examples.md', 'docs/validation-plan.md'
];
const WRITE_TOOLS = ['create_application', 'update_application', 'delete_application', 'sync_application', 'run_resource_action'];

function readJson(rel) {
  try {
    return JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
  } catch (e) {
    err(`${rel}: cannot parse JSON (${e.message})`);
    return null;
  }
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === '.git' || entry === 'node_modules') continue;
    const p = join(dir, entry);
    statSync(p).isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}

const isStr = (v) => typeof v === 'string';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- 1. plugin.json
const plugin = readJson('plugin.json');
if (plugin) {
  const allowed = ['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions'];
  for (const k of Object.keys(plugin)) if (!allowed.includes(k)) err(`plugin.json: unknown top-level field "${k}" (schema is closed)`);
  plugin.$schema === PLUGIN_SCHEMA ? ok() : err(`plugin.json: $schema must be ${PLUGIN_SCHEMA}`);
  isStr(plugin.name) && plugin.name.length <= 64 && NAME_RE.test(plugin.name) ? ok() : err('plugin.json: invalid name');
  // Kiro requires these in addition to the Agent Plugins schema.
  isStr(plugin.version) && SEMVER_RE.test(plugin.version) ? ok() : err('plugin.json: version must be semantic (x.y.z)');
  isStr(plugin.description) && plugin.description.length > 0 ? ok() : err('plugin.json: description required (Kiro)');
  if (!isObj(plugin.author) || !isStr(plugin.author.name)) err('plugin.json: author.name required (Kiro)');
  else {
    for (const k of Object.keys(plugin.author)) if (!['name', 'email', 'url'].includes(k)) err(`plugin.json: author.${k} not allowed`);
    for (const k of Object.keys(plugin.author)) if (!isStr(plugin.author[k])) err(`plugin.json: author.${k} must be a string`);
    ok();
  }
  Array.isArray(plugin.keywords) && plugin.keywords.length > 0 && plugin.keywords.every(isStr) ? ok() : err('plugin.json: keywords must be a non-empty string array (Kiro activation)');
  for (const k of ['homepage', 'repository', 'license']) if (k in plugin && !isStr(plugin[k])) err(`plugin.json: ${k} must be a string`);
  plugin.license === 'Apache-2.0' ? ok() : err('plugin.json: license must be Apache-2.0');
  if ('extensions' in plugin && (!isObj(plugin.extensions) || !Object.values(plugin.extensions).every(isObj))) err('plugin.json: extensions values must be objects');
  if (new Set(plugin.keywords ?? []).size !== (plugin.keywords ?? []).length) warn('plugin.json: duplicate keywords');
}

// ---------------------------------------------------------------- 2. mcp.json
const mcp = readJson('mcp.json');
if (mcp) {
  for (const k of Object.keys(mcp)) if (!['$schema', 'mcpServers'].includes(k)) err(`mcp.json: unknown top-level field "${k}"`);
  mcp.$schema === MCP_SCHEMA ? ok() : err(`mcp.json: $schema must be ${MCP_SCHEMA}`);
  if (plugin && mcp.$schema?.split('/')[4] !== plugin.$schema?.split('/')[4]) err('mcp.json: schema version must match plugin.json');
  if (!isObj(mcp.mcpServers)) err('mcp.json: mcpServers must be an object');
  for (const [name, s] of Object.entries(mcp.mcpServers ?? {})) {
    const where = `mcp.json: mcpServers.${name}`;
    if (s.type !== 'stdio') {
      err(`${where}: this Power must use stdio transport for local development`);
      continue;
    }
    for (const k of Object.keys(s)) if (!['type', 'command', 'args', 'env', 'cwd'].includes(k)) err(`${where}: field "${k}" not allowed by the stdio schema`);
    isStr(s.command) && s.command.length > 0 && !/\s/.test(s.command) ? ok() : err(`${where}: command must be a single executable token`);
    if ('args' in s && !(Array.isArray(s.args) && s.args.every(isStr))) err(`${where}: args must be a string array`);
    if ('env' in s) {
      if (!isObj(s.env) || !Object.values(s.env).every(isStr)) err(`${where}: env values must be strings`);
      for (const k of ['PLUGIN_ROOT', 'PLUGIN_DATA']) if (k in (s.env ?? {})) err(`${where}: env may not define ${k}`);
    }
    if ('cwd' in s && !/^(?:\.\/|\$\{PLUGIN_ROOT\}(?:\/|$)|\$\{PLUGIN_DATA\}(?:\/|$))/.test(s.cwd)) err(`${where}: invalid cwd`);

    // --- Power security policy ---
    const env = s.env ?? {};
    env.MCP_READ_ONLY === 'true' ? ok() : err(`${where}: MCP_READ_ONLY must be "true" by default`);
    for (const k of ['ARGOCD_BASE_URL', 'ARGOCD_API_TOKEN']) {
      env[k] === `\${${k}}` ? ok() : err(`${where}: ${k} must be the placeholder \${${k}} (never a literal value)`);
    }
    if ('NODE_TLS_REJECT_UNAUTHORIZED' in env) err(`${where}: NODE_TLS_REJECT_UNAUTHORIZED must never be set`);
    const pkg = (s.args ?? []).find((a) => a.startsWith('argocd-mcp'));
    /^argocd-mcp@\d+\.\d+\.\d+$/.test(pkg ?? '') ? ok() : err(`${where}: argocd-mcp must be pinned to an exact version (found "${pkg}")`);
    (s.args ?? []).includes('stdio') ? ok() : err(`${where}: args must select the stdio subcommand`);
  }
}

// ---------------------------------------------------------------- 3. skills
function parseFrontmatter(text, where) {
  if (!text.startsWith('---\n')) {
    err(`${where}: must start with YAML frontmatter`);
    return null;
  }
  const end = text.indexOf('\n---', 4);
  if (end < 0) {
    err(`${where}: unterminated frontmatter`);
    return null;
  }
  const fm = {};
  let currentMap = null;
  for (const line of text.slice(4, end).split('\n')) {
    if (!line.trim()) continue;
    const nested = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(.*)$/);
    if (nested && currentMap) {
      fm[currentMap][nested[1]] = nested[2].replace(/^"(.*)"$/, '$1');
      continue;
    }
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!m) {
      err(`${where}: unsupported frontmatter line "${line}"`);
      continue;
    }
    const [, key, raw] = m;
    if (raw === '') {
      fm[key] = {};
      currentMap = key;
      continue;
    }
    currentMap = null;
    const quoted = /^".*"$/.test(raw) || /^'.*'$/.test(raw);
    if (!quoted && (/: /.test(raw) || / #/.test(raw))) err(`${where}: frontmatter "${key}" contains ": " or " #" - quote it to keep YAML valid`);
    fm[key] = quoted ? raw.slice(1, -1) : raw;
  }
  return fm;
}

const skillsDir = join(ROOT, 'skills');
const skillNames = existsSync(skillsDir) ? readdirSync(skillsDir).filter((d) => statSync(join(skillsDir, d)).isDirectory()) : [];
for (const req of REQUIRED_SKILLS) skillNames.includes(req) ? ok() : err(`skills/${req}: required skill missing`);
for (const dir of skillNames) {
  const file = join(skillsDir, dir, 'SKILL.md');
  const where = `skills/${dir}/SKILL.md`;
  if (!existsSync(file)) {
    err(`${where}: missing`);
    continue;
  }
  const text = readFileSync(file, 'utf8');
  const fm = parseFrontmatter(text, where);
  if (!fm) continue;
  for (const k of Object.keys(fm)) if (!['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'].includes(k)) warn(`${where}: non-standard frontmatter field "${k}"`);
  isStr(fm.name) && fm.name.length <= 64 && SKILL_NAME_RE.test(fm.name) ? ok() : err(`${where}: invalid name "${fm.name}"`);
  fm.name === dir ? ok() : err(`${where}: name "${fm.name}" must match directory "${dir}"`);
  isStr(fm.description) && fm.description.length >= 1 && fm.description.length <= 1024 ? ok() : err(`${where}: description must be 1-1024 chars (has ${fm.description?.length ?? 0})`);
  if (isStr(fm.description) && !/keywords/i.test(fm.description)) warn(`${where}: description has no activation keywords`);
  if (fm.compatibility && (fm.compatibility.length < 1 || fm.compatibility.length > 500)) err(`${where}: compatibility must be 1-500 chars`);
  if (fm.metadata && !isObj(fm.metadata)) err(`${where}: metadata must be a map`);
  const lines = text.split('\n').length;
  lines < 500 ? ok() : err(`${where}: ${lines} lines; keep SKILL.md under 500 lines`);
  const approxTokens = Math.round(text.length / 4);
  if (approxTokens > 5000) warn(`${where}: ~${approxTokens} tokens; recommended < 5000`);
}

// ---------------------------------------------------------------- 4. tool references
const matrixPath = join(ROOT, 'skills/argocd-fundamentals/references/capability-matrix.md');
const knownTools = new Set();
if (existsSync(matrixPath)) {
  for (const m of readFileSync(matrixPath, 'utf8').matchAll(/^\| `([a-z_]+)` \|/gm)) knownTools.add(m[1]);
}
knownTools.size === 16 ? ok() : err(`capability matrix: expected 16 verified tools, found ${knownTools.size}`);
for (const w of WRITE_TOOLS) knownTools.has(w) ? ok() : err(`capability matrix: write tool ${w} missing`);

const mdFiles = walk(ROOT).filter((f) => f.endsWith('.md'));
// Any backticked snake_case identifier starting with an operation verb is treated as a tool reference.
const TOOL_RE = /`((?:list|get|create|update|delete|sync|run|rollback|refresh|terminate|patch|apply|restart|scale|diff|watch|set|describe|exec|edit|remove|add)_[a-z_]+)`/g;
for (const f of mdFiles) {
  const text = readFileSync(f, 'utf8');
  for (const m of text.matchAll(TOOL_RE)) {
    if (!knownTools.has(m[1])) err(`${relative(ROOT, f)}: references unknown MCP tool \`${m[1]}\` (not in verified capability matrix)`);
  }
}
ok();

// ---------------------------------------------------------------- 5. links
for (const f of mdFiles) {
  const text = readFileSync(f, 'utf8').replace(/```[\s\S]*?```/g, '');
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1];
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const pathPart = target.split('#')[0];
    const abs = resolve(dirname(f), pathPart);
    if (!existsSync(abs)) err(`${relative(ROOT, f)}: broken link → ${target}`);
    const rel = relative(ROOT, f);
    if (rel.startsWith(`skills${sep}`)) {
      const skillRoot = join(ROOT, ...rel.split(sep).slice(0, 2));
      if (!abs.startsWith(skillRoot + sep)) err(`${rel}: link escapes its skill directory → ${target} (skills must be self-contained)`);
    }
  }
}
ok();

// ---------------------------------------------------------------- 6. secrets
const SECRET_PATTERNS = [
  [/eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/, 'JWT'],
  [/AKIA[0-9A-Z]{16}/, 'AWS access key ID'],
  [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'private key'],
  [/gh[pousr]_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/NODE_TLS_REJECT_UNAUTHORIZED["']?\s*[:=]\s*["']?0/, 'TLS verification disabled']
];
for (const f of walk(ROOT)) {
  if (/\.(png|jpg|gif|tgz)$/.test(f) || f.endsWith(`scripts${sep}validate.mjs`)) continue;
  const text = readFileSync(f, 'utf8');
  for (const [re, label] of SECRET_PATTERNS) {
    if (re.test(text)) {
      // Documentation may mention the TLS anti-pattern in prose (as a warning) but not in config.
      if (label === 'TLS verification disabled' && f.endsWith('.md')) continue;
      err(`${relative(ROOT, f)}: possible ${label} committed`);
    }
  }
}
ok();

// ---------------------------------------------------------------- 7. repo
for (const f of REQUIRED_FILES) existsSync(join(ROOT, f)) ? ok() : err(`${f}: required file missing`);
if (existsSync(join(ROOT, 'LICENSE'))) {
  const lic = readFileSync(join(ROOT, 'LICENSE'), 'utf8');
  /Apache License\s+Version 2\.0/.test(lic) ? ok() : err('LICENSE: not Apache-2.0');
  if (/Argoproj Contributors/.test(lic)) err('LICENSE: copyright line must not name Argoproj');
}
if (existsSync(join(ROOT, 'README.md'))) {
  /not affiliated/i.test(readFileSync(join(ROOT, 'README.md'), 'utf8')) ? ok() : err('README.md: missing non-affiliation disclaimer');
}
if (existsSync(join(ROOT, 'CHANGELOG.md')) && plugin) {
  readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8').includes(`[${plugin.version}]`) ? ok() : err(`CHANGELOG.md: no entry for version ${plugin.version}`);
}

// ---------------------------------------------------------------- report
for (const w of warnings) console.log(`WARN  ${w}`);
for (const e of errors) console.log(`ERROR ${e}`);
console.log(`\n${checks} checks passed, ${errors.length} errors, ${warnings.length} warnings`);
process.exit(errors.length ? 1 : 0);
