// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/export-server.js` and `dist/export-server.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open, realpath, stat, type FileHandle } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';
import { KlaviyoAriadaError } from './errors.js';

export interface ExportServer {
  readonly filePath: string;
  readonly url: string;
  close(): Promise<void>;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.htm': 'text/html; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

function respond(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(body);
}

function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(`${root}${sep}`);
}

export async function startExportServer(inputPath: string): Promise<ExportServer> {
  let filePath: string;
  try {
    filePath = await realpath(resolve(inputPath));
    const details = await stat(filePath);
    if (!details.isFile()) {
      throw new Error('path is not a regular file');
    }
  }
  catch (error) {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Exported Klaviyo HTML is not a readable regular file: ${inputPath}`, { inputPath, cause: error instanceof Error ? error.message : String(error) });
  }
  const root = dirname(filePath);
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('allow', 'GET, HEAD');
        respond(response, 405, 'Method not allowed');
        return;
      }
      let pathname: string;
      try {
        pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://127.0.0.1').pathname);
      }
      catch {
        respond(response, 400, 'Invalid request path');
        return;
      }
      const unresolved = pathname === '/' ? filePath : resolve(root, pathname.slice(1));
      let candidate: string;
      try {
        candidate = await realpath(unresolved);
      }
      catch {
        respond(response, 404, 'Not found');
        return;
      }
      if (!isInside(root, candidate)) {
        respond(response, 403, 'Forbidden');
        return;
      }
      // One open, and both questions asked of the handle: the size in the
      // headers and the bytes served must come from the same opened file, not
      // from a stat of the path followed by a stream of the path again.
      // (Recorded divergence from dist/, whose recovered form statted the
      // path and then streamed it by path; see the release registry.)
      let handle: FileHandle | undefined;
      try {
        handle = await open(candidate, 'r');
        const details = await handle.stat();
        if (!details.isFile()) {
          respond(response, 404, 'Not found');
          return;
        }
        response.writeHead(200, {
          'content-length': details.size,
          'content-type': CONTENT_TYPES[extname(candidate).toLowerCase()] ?? 'application/octet-stream',
          'x-content-type-options': 'nosniff',
        });
        if (request.method === 'HEAD') {
          response.end();
          return;
        }
        response.end(await handle.readFile());
      }
      finally {
        await handle?.close();
      }
    })().catch((error) => {
      if (!response.headersSent) {
        respond(response, 500, error instanceof Error ? error.message : 'Export server failed');
      }
      else {
        response.destroy(error instanceof Error ? error : undefined);
      }
    });
  });
  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      const onError = (error: Error) => rejectListen(error);
      server.once('error', onError);
      server.listen(0, '127.0.0.1', () => {
        server.off('error', onError);
        resolveListen();
      });
    });
  }
  catch (error) {
    throw new KlaviyoAriadaError('EXPORT_SERVER_FAILED', 'Could not start the loopback server for exported Klaviyo HTML', { cause: error instanceof Error ? error.message : String(error) });
  }
  const address = server.address() as { readonly port: number };
  return {
    filePath,
    url: `http://127.0.0.1:${address.port}/`,
    close: async () => {
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      });
    },
  };
}
