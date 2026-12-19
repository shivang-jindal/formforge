import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createStaticServer, type StaticServerOptions } from '../src/server.ts';

interface RunningServer {
  base: string;
  port: number;
  logs: string[];
  close(): Promise<void>;
}

async function startServer(root: string, options: Partial<StaticServerOptions> = {}): Promise<RunningServer> {
  const logs: string[] = [];
  const server = createStaticServer({ root, logger: (line) => logs.push(line), ...options });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    port,
    logs,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

async function makeRoot(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'formforge-serve-'));
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, 'utf8');
  }
  return root;
}

function rawGet(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET' }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        body += chunk;
      });
      res.on('end', () => resolvePromise({ status: res.statusCode ?? 0, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('serves index.html for the root path', async () => {
  const root = await makeRoot({ 'index.html': '<h1>hi</h1>' });
  const server = await startServer(root);
  try {
    const response = await fetch(`${server.base}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/html/);
    assert.equal(await response.text(), '<h1>hi</h1>');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('serves nested files with their content type', async () => {
  const root = await makeRoot({ 'forms/contact.html': '<!doctype html><p>form</p>', 'data.json': '{"a":1}' });
  const server = await startServer(root);
  try {
    const page = await fetch(`${server.base}/forms/contact.html`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type') ?? '', /text\/html/);
    const data = await fetch(`${server.base}/data.json`);
    assert.equal(data.status, 200);
    assert.match(data.headers.get('content-type') ?? '', /application\/json/);
    assert.equal(await data.text(), '{"a":1}');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('returns 404 for a missing file', async () => {
  const root = await makeRoot({ 'index.html': 'ok' });
  const server = await startServer(root);
  try {
    const response = await fetch(`${server.base}/missing.html`);
    assert.equal(response.status, 404);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('refuses to serve files outside the root', async () => {
  const parent = await mkdtemp(join(tmpdir(), 'formforge-serve-'));
  const root = join(parent, 'public');
  await mkdir(root);
  await writeFile(join(parent, 'secret.txt'), 'top secret', 'utf8');
  const server = await startServer(root);
  try {
    const encoded = await rawGet(server.port, '/%2e%2e%2fsecret.txt');
    assert.equal(encoded.status, 403);
    assert.ok(!encoded.body.includes('top secret'));
  } finally {
    await server.close();
    await rm(parent, { recursive: true, force: true });
  }
});

test('echoes a JSON submission and prints it', async () => {
  const root = await makeRoot({});
  const server = await startServer(root);
  try {
    const response = await fetch(`${server.base}/submit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ form: 'Contact us', fields: { name: 'Ada', email: 'ada@example.com' } }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    const log = server.logs.join('\n');
    assert.match(log, /submission on \/submit/);
    assert.match(log, /"name": "Ada"/);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects a submission that is not valid JSON', async () => {
  const root = await makeRoot({});
  const server = await startServer(root);
  try {
    const response = await fetch(`${server.base}/submit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not json',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { ok: false, error: 'body must be valid JSON' });
    assert.deepEqual(server.logs, []);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('appends submissions to a file when savePath is set', async () => {
  const root = await makeRoot({});
  const savePath = join(root, 'submissions.jsonl');
  const server = await startServer(root, { savePath });
  try {
    for (const name of ['Ada', 'Grace']) {
      const response = await fetch(`${server.base}/submit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      assert.equal(response.status, 200);
    }
    const lines = (await readFile(savePath, 'utf8')).trim().split('\n');
    assert.equal(lines.length, 2);
    const first = JSON.parse(lines[0]!) as { receivedAt: string; path: string; body: { name: string } };
    assert.equal(first.path, '/submit');
    assert.equal(first.body.name, 'Ada');
    assert.ok(!Number.isNaN(Date.parse(first.receivedAt)));
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('answers CORS preflight requests', async () => {
  const root = await makeRoot({});
  const server = await startServer(root);
  try {
    const response = await fetch(`${server.base}/submit`, { method: 'OPTIONS' });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects other methods', async () => {
  const root = await makeRoot({});
  const server = await startServer(root);
  try {
    const response = await fetch(`${server.base}/`, { method: 'DELETE' });
    assert.equal(response.status, 405);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
