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

import { open, realpath, type FileHandle } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

import { ElectronAriadaError } from './errors.js';
import type { RendererPathTarget } from './target.js';

export interface RendererServer {
  readonly url: string;
  close(): Promise<void>;
}

const MIME_TYPES: Readonly<Record<string, string>> = {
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
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function isInside(root: string, candidate: string): boolean {
  const fromRoot = relative(root, candidate);
  return (
    fromRoot === '' ||
    (!fromRoot.startsWith(`..${sep}`) && fromRoot !== '..' && !isAbsolute(fromRoot))
  );
}

function textResponse(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    'cache-control': 'no-store',
    connection: 'close',
    'content-length': Buffer.byteLength(body),
    'content-type': 'text/plain; charset=utf-8',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

export async function serveRendererOutput(target: RendererPathTarget): Promise<RendererServer> {
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('allow', 'GET, HEAD');
        textResponse(response, 405, 'Method Not Allowed\n');
        return;
      }
      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname).replaceAll('\\', '/');
      }
      catch {
        textResponse(response, 400, 'Bad Request\n');
        return;
      }
      const segments = pathname.split('/').filter(Boolean);
      if (segments.some((segment) => segment === '..' || segment.includes('\0'))) {
        textResponse(response, 403, 'Forbidden\n');
        return;
      }
      const candidate = resolve(target.rootDir, segments.length === 0 ? target.entryUrlPath.slice(1) : segments.join('/'));
      if (!isInside(target.rootDir, candidate)) {
        textResponse(response, 403, 'Forbidden\n');
        return;
      }
      let handle: FileHandle | undefined;
      try {
        const file = await realpath(candidate);
        // One open, and both questions asked of the handle: the size in
        // the headers and the bytes served must come from the same opened
        // file, not from two resolutions of the name. (Recorded divergence
        // from dist/, whose recovered form asked the path and then
        // streamed it by path again; see the release registry.)
        handle = await open(file, 'r');
        const metadata = await handle.stat();
        if (!metadata.isFile() || !isInside(target.rootDir, file)) {
          textResponse(response, 403, 'Forbidden\n');
          return;
        }
        const body = request.method === 'HEAD' ? undefined : await handle.readFile();
        response.writeHead(200, {
          'cache-control': 'no-store',
          connection: 'close',
          'content-length': metadata.size,
          'content-type': MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
          'x-content-type-options': 'nosniff',
        });
        response.end(body);
      }
      catch {
        textResponse(response, 404, 'Not Found\n');
        return;
      }
      finally {
        await handle?.close();
      }
    })();
  });
  try {
    await new Promise<void>((resolveListen, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject);
        resolveListen();
      });
    });
  }
  catch (error) {
    throw new ElectronAriadaError('SERVER_FAILED', 'Unable to start renderer loopback server', {
      cause: error instanceof Error ? error.message : String(error),
    });
  }
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new ElectronAriadaError('SERVER_FAILED', 'Renderer server did not expose a TCP address');
  }
  const port = address.port;
  let closed = false;
  return {
    url: `http://127.0.0.1:${port}${target.entryUrlPath}`,
    close: async () => {
      if (closed) return;
      closed = true;
      server.closeIdleConnections();
      await new Promise<void>((resolveClose, reject) => {
        server.close((error) => (error ? reject(error) : resolveClose()));
      });
    },
  };
}
