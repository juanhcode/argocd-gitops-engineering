#!/usr/bin/env node
// Minimal, dependency-free mock of the Argo CD REST API (subset used by argocd-mcp).
// Binds to 127.0.0.1 only. Records every request so tests can assert what the MCP
// server actually sent (for example, that write payloads were or were not sent).
//
// Usage as a library: const mock = await startMockArgoCD({ token: 'test-token' });
// Usage standalone:   node tests/mock-argocd/server.mjs [port]   (token: test-token)

import http from 'node:http';
import { fileURLToPath } from 'node:url';
import * as fx from './fixtures.mjs';

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

const unauthenticated = (res) =>
  // Argo CD returns gRPC-gateway style errors; code 16 = UNAUTHENTICATED.
  json(res, 401, { error: 'invalid session: token signature is invalid', code: 16, message: 'invalid session: token signature is invalid' });

const notFound = (res, what) => json(res, 404, { error: `${what} not found`, code: 5, message: `${what} not found` });

export function startMockArgoCD({ token = 'test-token', port = 0 } = {}) {
  const requests = [];

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url, 'http://127.0.0.1');
      const body = raw ? safeParse(raw) : undefined;
      requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, auth: req.headers.authorization });

      if (req.headers.authorization !== `Bearer ${token}`) return unauthenticated(res);

      const p = url.pathname.split('/').filter(Boolean); // ['api','v1',...]
      if (p[0] !== 'api' || p[1] !== 'v1') return notFound(res, 'route');
      const [, , collection, name, sub, sub2] = p;

      if (collection === 'clusters' && !name) return json(res, 200, fx.clusters);

      if (collection === 'projects' && name) {
        return fx.projects[name] ? json(res, 200, fx.projects[name]) : notFound(res, `appprojects.argoproj.io "${name}"`);
      }

      if (collection !== 'applications') return notFound(res, 'route');

      if (!name) {
        if (req.method === 'POST') return json(res, 200, body); // create_application echoes payload
        const search = url.searchParams.get('search');
        const items = Object.values(fx.applications).filter((a) => !search || a.metadata.name.includes(search));
        return json(res, 200, { metadata: { resourceVersion: '1000' }, items });
      }

      const appObj = fx.applications[name];
      if (!appObj) return notFound(res, `applications.argoproj.io "${name}"`);

      if (!sub) {
        if (req.method === 'GET') return json(res, 200, appObj);
        if (req.method === 'PUT') return json(res, 200, body);
        if (req.method === 'DELETE') return json(res, 200, {});
      }
      if (sub === 'sync' && req.method === 'POST') return json(res, 200, { ...appObj, operation: { sync: body ?? {} } });
      if (sub === 'resource-tree') return json(res, 200, fx.resourceTrees[name] ?? { nodes: [] });
      if (sub === 'managed-resources') return json(res, 200, fx.managedResources[name] ?? { items: [] });

      if (sub === 'events') {
        let items = fx.events[name] ?? [];
        const uid = url.searchParams.get('resourceUID');
        if (uid) items = items.filter((e) => e.involvedObject.uid === uid);
        return json(res, 200, { metadata: {}, items });
      }

      if (sub === 'logs') {
        // Argo CD streams newline-delimited JSON objects wrapped in {"result": ...}.
        res.writeHead(200, { 'Content-Type': 'application/json' });
        const podName = url.searchParams.get('resourceName') ?? 'unknown';
        for (const line of fx.logs[name] ?? []) {
          res.write(JSON.stringify({ result: { content: line, podName, timeStampStr: line.slice(0, 20), last: false } }) + '\n');
        }
        res.write(JSON.stringify({ result: { content: '', podName, last: true } }) + '\n');
        return res.end();
      }

      if (sub === 'resource' && !sub2) {
        const key = `${url.searchParams.get('kind')}/${url.searchParams.get('namespace')}/${url.searchParams.get('resourceName')}`;
        return fx.manifests[key] ? json(res, 200, { manifest: fx.manifests[key] }) : notFound(res, `resource ${key}`);
      }
      if (sub === 'resource' && sub2 === 'actions') {
        if (req.method === 'POST') return json(res, 200, appObj);
        return json(res, 200, fx.resourceActions[url.searchParams.get('kind')] ?? { actions: [] });
      }

      return notFound(res, 'route');
    });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const { port: actual } = server.address();
      resolve({
        url: `http://127.0.0.1:${actual}`,
        requests,
        close: () => new Promise((r) => server.close(r))
      });
    });
  });
}

function safeParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mock = await startMockArgoCD({ port: Number(process.argv[2] ?? 8089) });
  console.log(`Mock Argo CD API listening on ${mock.url} (token: test-token)`);
}
