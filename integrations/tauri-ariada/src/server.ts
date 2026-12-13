// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/server.js` and `dist/server.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve } from 'node:path';

export interface LoopbackStaticServer {
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly url: string;
  close(): Promise<void>;
}

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export async function serveFrontendDist(
  directory: string,
): Promise<LoopbackStaticServer> {
  const root = await realpath(directory);
  const rootStats = await stat(root);
  if (!rootStats.isDirectory()) throw new Error(`Static frontend root is not a directory: ${root}`);
  let expectedHost = '';
  const server = createServer((request, response) => {
    void handleRequest(root, expectedHost, request, response).catch((error) => {
      if (!response.headersSent) {
        send(response, 500, 'Internal server error');
      } else {
        response.destroy(error instanceof Error ? error : new Error(String(error)));
      }
    });
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error) => rejectListen(error);
    server.once('error', onError);
    server.listen({ host: '127.0.0.1', port: 0, exclusive: true }, () => {
      server.off('error', onError);
      resolveListen();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('Loopback server did not expose a TCP address');
  }
  const port = address.port;
  expectedHost = `127.0.0.1:${port}`;
  let closed = false;
  return {
    host: '127.0.0.1',
    port,
    url: `http://${expectedHost}/`,
    async close() {
      if (closed) return;
      closed = true;
      server.closeAllConnections();
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => (error === undefined ? resolveClose() : rejectClose(error)));
      });
    },
  };
}

async function handleRequest(
  root: string,
  expectedHost: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.headers.host !== expectedHost) {
    send(response, 421, 'Misdirected request');
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('Allow', 'GET, HEAD');
    send(response, 405, 'Method not allowed');
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(
      new URL(request.url ?? '/', `http://${expectedHost}`).pathname,
    );
  } catch {
    send(response, 400, 'Invalid request path');
    return;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) {
    send(response, 400, 'Invalid request path');
    return;
  }
  const segments = pathname.split('/');
  if (segments.some((segment) => segment === '..')) {
    send(response, 403, 'Forbidden');
    return;
  }
  const relativePath = pathname.replace(/^\/+/, '') || 'index.html';
  const lexicalPath = resolve(root, relativePath);
  if (!isContained(root, lexicalPath)) {
    send(response, 403, 'Forbidden');
    return;
  }
  let filePath: string;
  try {
    filePath = await realpath(lexicalPath);
    let fileStats = await stat(filePath);
    if (fileStats.isDirectory()) {
      filePath = await realpath(resolve(filePath, 'index.html'));
      fileStats = await stat(filePath);
    }
    if (!fileStats.isFile() || !isContained(root, filePath)) {
      send(response, 403, 'Forbidden');
      return;
    }
    response.statusCode = 200;
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader(
      'Content-Type',
      CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    );
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.method === 'HEAD') {
      response.end();
      return;
    }
    await streamFile(filePath, response);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      send(response, 404, 'Not found');
      return;
    }
    throw error;
  }
}

function isContained(parent: string, candidate: string): boolean {
  const rel = relative(parent, candidate);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

function streamFile(path: string, response: ServerResponse): Promise<void> {
  return new Promise<void>((resolveStream, rejectStream) => {
    const stream = createReadStream(path);
    stream.once('error', rejectStream);
    response.once('finish', resolveStream);
    response.once('close', resolveStream);
    stream.pipe(response);
  });
}

function send(response: ServerResponse, status: number, body: string): void {
  response.statusCode = status;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'text/plain; charset=utf-8');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(`${body}\n`);
}
