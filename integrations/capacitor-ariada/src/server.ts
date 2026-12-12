// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/server.js` and `dist/server.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open, realpath } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

import { CapacitorAriadaError } from './errors.js';

export interface WebBundleServer {
  readonly url: string;
  close(): Promise<void>;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function isInside(root: string, candidate: string): boolean {
  const pathFromRoot = relative(root, candidate);
  return (pathFromRoot === '' ||
    (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== '..' && !isAbsolute(pathFromRoot)));
}

function send(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'text/plain; charset=utf-8',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

async function serve(root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.setHeader('allow', 'GET, HEAD');
    send(response, 405, 'Method not allowed');
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
  }
  catch {
    send(response, 400, 'Invalid URL');
    return;
  }
  if (pathname.includes('\0')) {
    send(response, 400, 'Invalid path');
    return;
  }
  if (pathname.endsWith('/'))
    pathname += 'index.html';
  const lexicalPath = resolve(root, `.${pathname}`);
  if (!isInside(root, lexicalPath)) {
    send(response, 403, 'Forbidden');
    return;
  }
  try {
    const filePath = await realpath(lexicalPath);
    // One open, and both questions asked of the handle. Asking the path twice
    // leaves a gap in which the name can come to mean a different file, and
    // the answer to the first question then vouches for the second one's
    // contents. (Recorded divergence from dist/, whose recovered form asked
    // twice; see the release registry.)
    const handle = await open(filePath, 'r');
    try {
      const metadata = await handle.stat();
      if (!isInside(root, filePath) || !metadata.isFile()) {
        send(response, 404, 'Not found');
        return;
      }
      const body = request.method === 'HEAD' ? undefined : await handle.readFile();
      response.writeHead(200, {
        'cache-control': 'no-store',
        'content-length': metadata.size,
        'content-type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
        'x-content-type-options': 'nosniff',
      });
      response.end(body);
    }
    finally {
      await handle.close();
    }
  }
  catch {
    send(response, 404, 'Not found');
  }
}

export async function startWebBundleServer(webDir: string): Promise<WebBundleServer> {
  const root = await realpath(webDir);
  const server = createServer((request, response) => {
    void serve(root, request, response).catch((error: unknown) => {
      if (!response.headersSent)
        send(response, 500, 'Internal server error');
      else
        response.destroy(error instanceof Error ? error : undefined);
    });
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    const onError = (error: Error): void => rejectListen(error);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolveListen();
    });
  }).catch((error) => {
    throw new CapacitorAriadaError('SERVER_FAILURE', 'Unable to start the loopback web server', {
      cause: error instanceof Error ? error.message : String(error),
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new CapacitorAriadaError('SERVER_FAILURE', 'Loopback server did not expose a TCP port');
  }
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: async () => new Promise<void>((resolveClose, rejectClose) => {
      server.close((error) => (error ? rejectClose(error) : resolveClose()));
    }),
  };
}
