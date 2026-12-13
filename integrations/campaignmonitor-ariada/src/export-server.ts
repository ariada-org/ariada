// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/export-server.js` and `dist/export-server.d.ts`. The
// source this was built from was never committed; the compiled output is
// `tsc` with the types stripped, so the shapes come back from the declaration
// file and the bodies are the compiled ones.

import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { dirname, extname, resolve, sep } from 'node:path';

import { CampaignMonitorAriadaError } from './errors.js';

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
  response.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'text/plain; charset=utf-8',
    'x-content-type-options': 'nosniff',
  });
  response.end(body);
}

function isInside(root: string, candidate: string): boolean {
  return candidate === root || candidate.startsWith(root + sep);
}

export async function startExportServer(inputPath: string): Promise<ExportServer> {
  let filePath: string;
  try {
    filePath = await realpath(resolve(inputPath));
    const details = await stat(filePath);
    const extension = extname(filePath).toLowerCase();
    if (!details.isFile() || (extension !== '.html' && extension !== '.htm')) {
      throw new Error('path is not a regular .html or .htm file');
    }
  }
  catch (error) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Exported Campaign Monitor HTML is not a readable regular HTML file: ' + inputPath, { inputPath, cause: error instanceof Error ? error.message : String(error) });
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
        if (!isInside(root, candidate)) {
          respond(response, 403, 'Forbidden');
          return;
        }
        const details = await stat(candidate);
        if (!details.isFile()) {
          respond(response, 404, 'Not found');
          return;
        }
        response.writeHead(200, {
          'cache-control': 'no-store',
          'content-length': details.size,
          'content-type': CONTENT_TYPES[extname(candidate).toLowerCase()] ?? 'application/octet-stream',
          'x-content-type-options': 'nosniff',
        });
        if (request.method === 'HEAD') {
          response.end();
          return;
        }
        const stream = createReadStream(candidate);
        stream.on('error', () => response.destroy());
        stream.pipe(response);
      }
      catch {
        respond(response, 404, 'Not found');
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
    throw new CampaignMonitorAriadaError('EXPORT_SERVER_FAILED', 'Could not start the loopback server for exported Campaign Monitor HTML', { cause: error instanceof Error ? error.message : String(error) });
  }
  const address = server.address() as { readonly port: number };
  return {
    filePath,
    url: 'http://127.0.0.1:' + address.port + '/',
    close: async () => {
      if (!server.listening) {
        return;
      }
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      });
    },
  };
}
