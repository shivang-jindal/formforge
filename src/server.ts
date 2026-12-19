import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { appendFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

export const MAX_BODY_BYTES = 1024 * 1024;

export const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export interface StaticServerOptions {
  root: string;
  logger?: (line: string) => void;
  /** Append every accepted submission to this file as one JSON line. */
  savePath?: string;
}

const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type',
};

function jsonHeaders(): Record<string, string> {
  return { ...CORS_HEADERS, 'content-type': 'application/json; charset=utf-8' };
}

async function serveStatic(req: IncomingMessage, res: ServerResponse, root: string, pathname: string): Promise<void> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Bad request: malformed URL');
    return;
  }

  const target = resolve(root, `.${decoded}`);
  if (target !== root && !target.startsWith(root + sep)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let filePath = target;
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = join(filePath, 'index.html');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'content-type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
      'content-length': String(body.length),
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(`Not found: ${decoded}`);
  }
}

async function handleSubmission(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  logger: (line: string) => void,
  savePath: string | undefined,
): Promise<void> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = chunk as Buffer;
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      res.writeHead(413, jsonHeaders());
      res.end(JSON.stringify({ ok: false, error: `body larger than ${MAX_BODY_BYTES} bytes` }));
      req.destroy();
      return;
    }
    chunks.push(buffer);
  }

  const body = Buffer.concat(chunks).toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    res.writeHead(400, jsonHeaders());
    res.end(JSON.stringify({ ok: false, error: 'body must be valid JSON' }));
    return;
  }

  logger(`[formforge] submission on ${pathname}:`);
  logger(JSON.stringify(parsed, null, 2));

  if (savePath !== undefined) {
    try {
      const record = { receivedAt: new Date().toISOString(), path: pathname, body: parsed };
      appendFileSync(savePath, `${JSON.stringify(record)}\n`, 'utf8');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger(`[formforge] could not save submission to ${savePath}: ${message}`);
      res.writeHead(500, jsonHeaders());
      res.end(JSON.stringify({ ok: false, error: `submission could not be saved to ${savePath}` }));
      return;
    }
  }

  res.writeHead(200, jsonHeaders());
  res.end(JSON.stringify({ ok: true }));
}

export function createStaticServer(options: StaticServerOptions): Server {
  const root = resolve(options.root);
  const logger = options.logger ?? ((line: string): void => console.log(line));

  const server = createServer((req, res) => {
    const handle = async (): Promise<void> => {
      const method = req.method ?? 'GET';
      const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
      if (method === 'POST') {
        await handleSubmission(req, res, pathname, logger, options.savePath);
        return;
      }
      if (method === 'OPTIONS') {
        res.writeHead(204, CORS_HEADERS);
        res.end();
        return;
      }
      if (method !== 'GET' && method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD, POST, OPTIONS', 'content-type': 'text/plain; charset=utf-8' });
        res.end('Method not allowed');
        return;
      }
      await serveStatic(req, res, root, pathname);
    };
    handle().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logger(`[formforge] error: ${message}`);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal server error');
    });
  });

  return server;
}
