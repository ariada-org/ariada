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

import { open, realpath, stat, type FileHandle } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { CordovaAriadaError } from './errors.js';

export interface CordovaBundleServer {
  url: string;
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
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
};

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function normalizedEntry(entry: string): { relativePath: string; urlPath: string } {
  if (/^[a-z][a-z0-9+.-]*:/i.test(entry) || entry.startsWith('//')) {
    throw new CordovaAriadaError('ENTRY_INVALID', `Cordova content entry must refer to the local www bundle, received: ${entry}`);
  }
  const separator = entry.search(/[?#]/);
  const rawPath = separator === -1 ? entry : entry.slice(0, separator);
  const suffix = separator === -1 ? '' : entry.slice(separator);
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath).replaceAll('\\', '/');
  }
  catch (error) {
    throw new CordovaAriadaError('ENTRY_INVALID', `Cordova content entry is not valid URI text: ${entry}`, {
      cause: error,
    });
  }
  const segments = decoded.split('/').filter((segment) => segment !== '' && segment !== '.');
  if (segments.length === 0 || segments.some((segment) => segment === '..' || segment.includes('\0'))) {
    throw new CordovaAriadaError('ENTRY_INVALID', `Cordova content entry is unsafe: ${entry}`);
  }
  return {
    relativePath: segments.join('/'),
    urlPath: `/${segments.map(encodeURIComponent).join('/')}${suffix}`,
  };
}

function sendText(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, {
    'cache-control': 'no-store',
    connection: 'close',
    'content-type': 'text/plain; charset=utf-8',
    'content-length': Buffer.byteLength(body),
  });
  response.end(body);
}

export async function serveCordovaBundle(wwwDir: string, entry: string): Promise<CordovaBundleServer> {
  let root: string;
  try {
    root = await realpath(wwwDir);
    if (!(await stat(root)).isDirectory())
      throw new Error('not a directory');
  }
  catch (error) {
    throw new CordovaAriadaError('WWW_NOT_FOUND', `Cordova www output is not a directory: ${wwwDir}`, {
      cause: error,
    });
  }
  const requestedEntry = normalizedEntry(entry);
  const entryCandidate = resolve(root, requestedEntry.relativePath);
  let realEntry: string;
  try {
    realEntry = await realpath(entryCandidate);
    if (!(await stat(realEntry)).isFile())
      throw new Error('not a file');
  }
  catch (error) {
    throw new CordovaAriadaError('ENTRY_INVALID', `Cordova content entry does not exist in www: ${entry}`, { cause: error });
  }
  if (!isInside(root, realEntry)) {
    throw new CordovaAriadaError('ENTRY_INVALID', `Cordova content entry escapes www: ${entry}`);
  }
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('allow', 'GET, HEAD');
        sendText(response, 405, 'Method Not Allowed\n');
        return;
      }
      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
      }
      catch {
        sendText(response, 400, 'Bad Request\n');
        return;
      }
      const segments = pathname.replaceAll('\\', '/').split('/').filter(Boolean);
      if (segments.some((segment) => segment === '..' || segment.includes('\0'))) {
        sendText(response, 403, 'Forbidden\n');
        return;
      }
      let file: string;
      let handle: FileHandle | undefined;
      try {
        let candidate = resolve(root, segments.join('/'));
        let info = await stat(candidate);
        if (info.isDirectory()) {
          candidate = join(candidate, 'index.html');
          info = await stat(candidate);
        }
        file = await realpath(candidate);
        if (!info.isFile() || !isInside(root, file)) {
          sendText(response, 403, 'Forbidden\n');
          return;
        }
        // One open, and both questions asked of the handle: the size in
        // the headers and the bytes served must come from the same opened
        // file, not from two resolutions of the name. (Recorded divergence
        // from dist/, whose recovered form statted the path and then
        // streamed it by path again; see the release registry.)
        handle = await open(file, 'r');
        const fileInfo = await handle.stat();
        if (!fileInfo.isFile() || !isInside(root, file)) {
          sendText(response, 403, 'Forbidden\n');
          return;
        }
        const body = request.method === 'HEAD' ? undefined : await handle.readFile();
        response.writeHead(200, {
          'cache-control': 'no-store',
          connection: 'close',
          'content-length': fileInfo.size,
          'content-type': MIME_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
          'x-content-type-options': 'nosniff',
        });
        response.end(body);
      }
      catch {
        sendText(response, 404, 'Not Found\n');
        return;
      }
      finally {
        await handle?.close();
      }
    })();
  });
  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolveListen();
    });
  });
  const address = server.address() as unknown as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}${requestedEntry.urlPath}`,
    close: async () => {
      server.closeIdleConnections();
      await new Promise<void>((resolveClose, reject) => {
        server.close((error) => (error ? reject(error) : resolveClose()));
      });
    },
  };
}
