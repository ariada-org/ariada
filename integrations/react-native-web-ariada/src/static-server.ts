// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/static-server.js` and `dist/static-server.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open, realpath, stat, type FileHandle } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

import type { StaticServerHandle } from './types.js';

const CONTENT_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function send(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
    'content-type': 'text/plain; charset=utf-8',
  });
  response.end(body);
}

function isWithinRoot(root: string, path: string): boolean {
  return path === root || path.startsWith(`${root}${sep}`);
}

function errorCodeOf(error: unknown): string | undefined {
  return typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
    ? error.code
    : undefined;
}

function sendErrorResponse(response: ServerResponse, error: unknown): void {
  const code = errorCodeOf(error);
  send(
    response,
    code === 'ENOENT' ? 404 : 400,
    code === 'ENOENT' ? 'Not found\n' : 'Bad request\n',
  );
}

async function resolveCandidateFile(
  root: string,
  relativePath: string,
  response: ServerResponse,
): Promise<string | undefined> {
  let candidate = await realpath(resolve(root, relativePath));
  if (!isWithinRoot(root, candidate)) {
    send(response, 403, 'Forbidden\n');
    return undefined;
  }
  let candidateStats = await stat(candidate);
  if (candidateStats.isDirectory()) {
    candidate = await realpath(resolve(candidate, 'index.html'));
    if (!isWithinRoot(root, candidate)) {
      send(response, 403, 'Forbidden\n');
      return undefined;
    }
    candidateStats = await stat(candidate);
  }
  if (!candidateStats.isFile()) {
    send(response, 404, 'Not found\n');
    return undefined;
  }
  return candidate;
}

export async function serveBuildOutput(directory: string): Promise<StaticServerHandle> {
  const root = await realpath(resolve(directory));
  const rootStats = await stat(root);
  if (!rootStats.isDirectory()) {
    throw new Error(`React Native Web build output is not a directory: ${root}`);
  }
  const entryPath = await realpath(resolve(root, 'index.html'));
  if (!isWithinRoot(root, entryPath) || !(await stat(entryPath)).isFile()) {
    throw new Error(`React Native Web build output lacks index.html: ${root}`);
  }
  const server = createServer(async (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.setHeader('allow', 'GET, HEAD');
      send(response, 405, 'Method not allowed\n');
      return;
    }
    // One open, and the questions after it — kind, size, bytes — are put to
    // the handle rather than to the name again. (Recorded divergence from
    // dist/, whose recovered form stated the candidate and then streamed
    // that path; see the final report for this recovery.)
    let handle: FileHandle | undefined;
    try {
      const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
      const decodedPath = decodeURIComponent(requestUrl.pathname);
      const relativePath = decodedPath.replace(/^\/+/, '') || 'index.html';
      const candidate = await resolveCandidateFile(root, relativePath, response);
      if (candidate === undefined) return;
      handle = await open(candidate, 'r');
      const openedStats = await handle.stat();
      if (!openedStats.isFile()) {
        send(response, 404, 'Not found\n');
        return;
      }
      const body = request.method === 'HEAD' ? undefined : await handle.readFile();
      response.writeHead(200, {
        'cache-control': 'no-store',
        'content-length': openedStats.size,
        'content-type':
          CONTENT_TYPES[extname(candidate).toLowerCase()] ?? 'application/octet-stream',
      });
      response.end(body);
    } catch (error) {
      sendErrorResponse(response, error);
    } finally {
      await handle?.close();
    }
  });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolveListen();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('Loopback static server did not expose a TCP port');
  }
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: () =>
      new Promise<void>((resolveClose, reject) => {
        server.close((error) => (error === undefined ? resolveClose() : reject(error)));
      }),
  };
}
