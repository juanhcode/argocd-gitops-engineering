#!/usr/bin/env node
// End-to-end smoke test of the MCP configuration shipped in mcp.json.
//
// It spawns the exact server command from mcp.json (argocd-mcp over stdio),
// points it at a local mock Argo CD API on 127.0.0.1, and verifies:
//   - server startup and MCP handshake
//   - read-only tool exposure (MCP_READ_ONLY=true) and write-tool gating
//   - application inspection, events, logs, manifests
//   - authentication failure behaviour
//   - missing configuration behaviour
//   - default-token binding to the default base URL (no token exfiltration)
//   - update_application payload stripping (write mode, mock only)
//
// It NEVER contacts a real Argo CD instance: the base URL is always the local mock.
// Requires Node >= 18 and network access for `npx` to fetch argocd-mcp the first
// time (or set ARGOCD_MCP_ENTRY=/path/to/argocd-mcp/dist/index.js to run offline).

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMockArgoCD } from '../tests/mock-argocd/server.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mcpConfig = JSON.parse(readFileSync(join(ROOT, 'mcp.json'), 'utf8'));
const [serverName, serverDef] = Object.entries(mcpConfig.mcpServers)[0];

const READ_TOOLS = [
  'list_applications', 'list_clusters', 'get_application', 'get_appproject',
  'get_application_resource_tree', 'get_application_managed_resources',
  'get_application_workload_logs', 'get_application_events', 'get_resource_events',
  'get_resources', 'get_resource_actions'
].sort();
const WRITE_TOOLS = ['create_application', 'update_application', 'delete_application', 'sync_application', 'run_resource_action'].sort();

const TOKEN = 'test-token';
let failures = 0;
const results = [];

function check(name, cond, detail = '') {
  results.push({ name, ok: !!cond, detail });
  if (!cond) failures++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
}

// Resolve ${VAR} placeholders the way Kiro does, but from a test-only map.
function resolveEnv(template, values) {
  const out = {};
  for (const [k, v] of Object.entries(template ?? {})) {
    out[k] = v.replace(/\$\{([A-Z0-9_]+)\}/g, (_, name) => values[name] ?? '');
  }
  return out;
}

class McpClient {
  constructor(env) {
    const entry = process.env.ARGOCD_MCP_ENTRY;
    const [cmd, args] = entry ? [process.execPath, [entry, 'stdio']] : [serverDef.command, serverDef.args];
    // Minimal inherited environment: PATH/HOME are needed by npx; nothing else leaks in.
    const baseEnv = { PATH: process.env.PATH, HOME: process.env.HOME, npm_config_yes: 'true' };
    this.proc = spawn(cmd, args, { env: { ...baseEnv, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    this.stderr = '';
    this.proc.stderr.on('data', (d) => (this.stderr += d));
    this.pending = new Map();
    this.nextId = 1;
    let buf = '';
    this.proc.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          this.nonJsonStdout = (this.nonJsonStdout ?? '') + line + '\n';
          continue;
        }
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result);
        }
      }
    });
  }
  request(method, params, timeoutMs = 120000) {
    const id = this.nextId++;
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${method}; stderr: ${this.stderr.slice(-500)}`)), timeoutMs);
      this.pending.set(id, { resolve: (v) => (clearTimeout(t), resolve(v)), reject: (e) => (clearTimeout(t), reject(e)) });
    });
  }
  notify(method, params) {
    this.proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }
  async init() {
    const r = await this.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'power-smoke-test', version: '1.0.0' } });
    this.notify('notifications/initialized', {});
    return r;
  }
  async call(name, args = {}) {
    const r = await this.request('tools/call', { name, arguments: args });
    const text = r.content?.[0]?.text ?? '';
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { isError: !!r.isError, text, data };
  }
  close() {
    this.proc.kill();
  }
}

async function withClient(env, fn) {
  const c = new McpClient(env);
  try {
    return await fn(c);
  } finally {
    c.close();
  }
}

const mock = await startMockArgoCD({ token: TOKEN });
const other = await startMockArgoCD({ token: TOKEN }); // a second, "foreign" host
const secureEnv = (overrides = {}) => resolveEnv(serverDef.env, { ARGOCD_BASE_URL: mock.url, ARGOCD_API_TOKEN: TOKEN, ...overrides });

try {
  console.log(`# Server under test: "${serverName}" -> ${serverDef.command} ${serverDef.args.join(' ')}`);
  console.log(`# Mock Argo CD: ${mock.url}\n`);

  // --- Static config checks -------------------------------------------------
  check('mcp.json sets MCP_READ_ONLY=true', serverDef.env?.MCP_READ_ONLY === 'true');
  check('mcp.json uses stdio transport', serverDef.type === 'stdio' && serverDef.args.includes('stdio'));

  // --- Read-only mode (as shipped) -----------------------------------------
  await withClient(secureEnv(), async (c) => {
    const init = await c.init();
    check('MCP handshake succeeds', init?.serverInfo?.name === 'argocd-mcp', `server ${init?.serverInfo?.name}@${init?.serverInfo?.version}`);

    const { tools } = await c.request('tools/list', {});
    const names = tools.map((t) => t.name).sort();
    check('read-only mode exposes exactly the 11 read tools', JSON.stringify(names) === JSON.stringify(READ_TOOLS), names.join(','));
    check('read-only mode hides all 5 write tools', WRITE_TOOLS.every((w) => !names.includes(w)));
    check('no tool accepts an API token argument', tools.every((t) => !Object.keys(t.inputSchema?.properties ?? {}).some((k) => /token/i.test(k))));

    const list = await c.call('list_applications');
    check('list_applications returns all mock applications', list.data?.metadata?.totalItems === 6, `totalItems=${list.data?.metadata?.totalItems}`);
    const paged = await c.call('list_applications', { limit: 2, offset: 0 });
    check('list_applications supports limit/offset', paged.data?.items?.length === 2 && paged.data?.metadata?.hasMore === true);

    const app = await c.call('get_application', { applicationName: 'payments-api' });
    check('get_application reports Degraded health', app.data?.status?.health?.status === 'Degraded');

    const tree = await c.call('get_application_resource_tree', { applicationName: 'payments-api' });
    const pod = tree.data?.nodes?.find((n) => n.kind === 'Pod');
    check('resource tree exposes ImagePullBackOff pod', pod?.info?.some((i) => i.value === 'ImagePullBackOff'));

    const evs = await c.call('get_application_events', { applicationName: 'reports' });
    check('application events expose FailedScheduling', evs.data?.items?.some((e) => e.reason === 'FailedScheduling'));

    const rev = await c.call('get_resource_events', {
      applicationName: 'payments-api', applicationNamespace: 'argocd',
      resourceUID: 'uid-pod-payments-api-7d9f-abcde', resourceNamespace: 'payments', resourceName: 'payments-api-7d9f-abcde'
    });
    check('resource events filter by UID', rev.data?.items?.length === 2 && rev.data.items.every((e) => e.involvedObject.uid === 'uid-pod-payments-api-7d9f-abcde'));

    const ref = { uid: 'uid-deployment-orders-worker', kind: 'Deployment', namespace: 'orders', name: 'orders-worker', version: 'v1', group: 'apps' };
    const logs = await c.call('get_application_workload_logs', { applicationName: 'orders-worker', applicationNamespace: 'argocd', resourceRef: ref, container: 'worker' });
    check('workload logs are returned', Array.isArray(logs.data) && logs.data.some((l) => /DATABASE_URL/.test(l.content ?? '')));
    const logReq = mock.requests.filter((r) => r.path.endsWith('/logs')).pop();
    check('logs are a bounded, non-follow tail (tailLines=100, follow=false)', logReq?.query?.tailLines === '100' && logReq?.query?.follow === 'false');
    check('logs request does not request previous-container logs', !('previous' in (logReq?.query ?? {})), 'limitation: crashed-container logs from the previous instance are not retrievable');

    const man = await c.call('get_resources', { applicationName: 'orders-worker', applicationNamespace: 'argocd', resourceRefs: [ref] });
    check('get_resources returns live manifest', /orders-worker/.test(JSON.stringify(man.data)));

    const mr = await c.call('get_application_managed_resources', { applicationName: 'orders-worker', kind: 'ConfigMap' });
    check('managed resources expose target vs live state', mr.data?.items?.[0]?.modified === true);

    const acts = await c.call('get_resource_actions', { applicationName: 'orders-worker', applicationNamespace: 'argocd', resourceRef: ref });
    check('get_resource_actions lists actions (read-only discovery)', acts.data?.actions?.some((a) => a.name === 'restart'));

    const proj = await c.call('get_appproject', { projectName: 'payments' });
    check('get_appproject exposes sync windows', proj.data?.spec?.syncWindows?.length === 1);

    const cl = await c.call('list_clusters');
    check('list_clusters exposes connection state', cl.data?.items?.some((x) => x.connectionState?.status === 'Failed'));

    const missing = await c.call('get_application', { applicationName: 'does-not-exist' });
    check('unknown application returns Argo CD NotFound body (code 5)', missing.data?.code === 5, `isError=${missing.isError}`);

    // A write tool must not be callable in read-only mode.
    const before = mock.requests.length;
    let writeRejected = false;
    try {
      const w = await c.call('sync_application', { applicationName: 'guestbook' });
      writeRejected = w.isError;
    } catch {
      writeRejected = true;
    }
    check('sync_application is rejected in read-only mode', writeRejected);
    check('no HTTP request reached Argo CD for the rejected write', mock.requests.slice(before).every((r) => r.method === 'GET'));

    // Default token must never be sent to a caller-supplied foreign host.
    const foreign = await c.call('list_applications', { argocdBaseUrl: other.url });
    check('foreign argocdBaseUrl is refused without a registry token', foreign.isError && /Missing required ArgoCD API token/.test(foreign.text));
    check('foreign host received zero requests (no token exfiltration)', other.requests.length === 0);

    check('server writes only JSON-RPC to stdout', !c.nonJsonStdout, c.nonJsonStdout ? c.nonJsonStdout.slice(0, 200) : '');
  });

  // --- Authentication failure ----------------------------------------------
  await withClient(secureEnv({ ARGOCD_API_TOKEN: 'wrong-token' }), async (c) => {
    await c.init();
    const r = await c.call('list_applications');
    const raw = mock.requests.filter((x) => x.auth === 'Bearer wrong-token');
    check('invalid token reaches Argo CD and is rejected (401)', raw.length > 0);
    // Observed behaviour of argocd-mcp 0.9.0: HTTP errors are not mapped to isError;
    // list_applications masks them as an empty list. Skills must treat this as "unknown", not "no apps".
    check('auth failure via list_applications surfaces as an EMPTY list (not isError) — documented pitfall', !r.isError && r.data?.metadata?.totalItems === 0, `isError=${r.isError} totalItems=${r.data?.metadata?.totalItems}`);
    const g = await c.call('get_application', { applicationName: 'guestbook' });
    check('auth failure via get_application exposes Argo CD error code 16', g.data?.code === 16, `isError=${g.isError}`);
  });

  // --- Missing configuration -----------------------------------------------
  await withClient(secureEnv({ ARGOCD_BASE_URL: '', ARGOCD_API_TOKEN: '' }), async (c) => {
    await c.init();
    check('server starts even when credentials are missing', true);
    const r = await c.call('list_applications');
    check('missing base URL returns an explicit error', r.isError && /Missing required ArgoCD base URL/.test(r.text));
  });

  // --- Unreachable Argo CD --------------------------------------------------
  await withClient(secureEnv({ ARGOCD_BASE_URL: 'http://127.0.0.1:9' }), async (c) => {
    await c.init();
    const r = await c.call('list_applications');
    check('unreachable Argo CD returns isError', r.isError, r.text.slice(0, 80));
  });

  // --- Write mode (mock only) ----------------------------------------------
  if (!/^http:\/\/127\.0\.0\.1:/.test(mock.url)) throw new Error('refusing to run write-mode tests against a non-loopback target');
  await withClient({ ...secureEnv(), MCP_READ_ONLY: 'false' }, async (c) => {
    await c.init();
    const { tools } = await c.request('tools/list', {});
    const names = tools.map((t) => t.name).sort();
    check('write mode exposes all 16 tools', names.length === 16 && WRITE_TOOLS.every((w) => names.includes(w)));

    const ann = tools.find((t) => t.name === 'delete_application')?.annotations;
    check('0.9.0 publishes no destructiveHint annotations (approval must come from the Power)', !ann?.destructiveHint, JSON.stringify(ann ?? {}));

    const payload = {
      applicationName: 'orders-worker',
      application: {
        metadata: { name: 'orders-worker', namespace: 'argocd' },
        spec: {
          project: 'default',
          source: { repoURL: 'https://git.example.com/platform/deployments.git', path: 'apps/orders-worker', targetRevision: 'main', helm: { valueFiles: ['values-prod.yaml'] } },
          ignoreDifferences: [{ group: 'apps', kind: 'Deployment', jsonPointers: ['/spec/replicas'] }],
          destination: { server: 'https://kubernetes.default.svc', namespace: 'orders' },
          syncPolicy: { syncOptions: [], retry: { limit: 2, backoff: { duration: '5s', maxDuration: '1m', factor: 2 } } }
        }
      }
    };
    await c.call('update_application', payload);
    const put = mock.requests.filter((r) => r.method === 'PUT').pop();
    const sent = put?.body?.spec ?? {};
    check('update_application strips spec.source.helm from the PUT body', put && !sent.source?.helm, JSON.stringify(sent.source ?? {}));
    check('update_application strips spec.ignoreDifferences from the PUT body', put && !sent.ignoreDifferences);

    await c.call('sync_application', { applicationName: 'guestbook', dryRun: true });
    const sync = mock.requests.filter((r) => r.path.endsWith('/sync')).pop();
    check('sync_application forwards dryRun=true', sync?.body?.dryRun === true);
  });
} catch (e) {
  failures++;
  console.error('FATAL', e.message);
} finally {
  await mock.close();
  await other.close();
}

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed`);
process.exit(failures ? 1 : 0);
