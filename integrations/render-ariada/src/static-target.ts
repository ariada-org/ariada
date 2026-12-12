// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/static-target.js` and `dist/static-target.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

import { ConfigurationError } from './errors.js';
import type { LocalTargetServer } from './types.js';

const CONTENT_TYPES: Record<string, string> = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.txt': 'text/plain; charset=utf-8',
    '.wasm': 'application/wasm',
};

function isWithinRoot(root: string, candidate: string): boolean {
    return candidate === root || candidate.startsWith(`${root}${sep}`);
}

async function selectFile(root: string, pathname: string): Promise<string | undefined> {
    let decoded;
    try {
        decoded = decodeURIComponent(pathname);
    }
    catch {
        return undefined;
    }
    const relative = decoded.replace(/^\/+/, '') || 'index.html';
    let candidate = resolve(root, relative);
    if (!isWithinRoot(root, candidate))
        return undefined;
    try {
        const metadata = await stat(candidate);
        if (metadata.isDirectory())
            candidate = resolve(candidate, 'index.html');
        const fileMetadata = await stat(candidate);
        if (fileMetadata.isFile() && isWithinRoot(root, candidate))
            return candidate;
    }
    catch {
        // Single-page applications resolve unknown routes to their root document.
    }
    const fallback = resolve(root, 'index.html');
    try {
        return (await stat(fallback)).isFile() ? fallback : undefined;
    }
    catch {
        return undefined;
    }
}

async function handleRequest(root: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.writeHead(405, { Allow: 'GET, HEAD' });
        response.end();
        return;
    }
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const file = await selectFile(root, pathname);
    if (file === undefined) {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found\n');
        return;
    }
    response.writeHead(200, {
        'Cache-Control': 'no-store',
        'Content-Type': CONTENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
    });
    if (request.method === 'HEAD') {
        response.end();
        return;
    }
    createReadStream(file).pipe(response);
}

export async function startBuildOutputServer(directory: string): Promise<LocalTargetServer> {
    const root = resolve(directory);
    try {
        const rootMetadata = await stat(root);
        const entryMetadata = await stat(resolve(root, 'index.html'));
        if (!rootMetadata.isDirectory() || !entryMetadata.isFile())
            throw new Error('not a static build');
    }
    catch {
        throw new ConfigurationError('Build output must be a directory containing index.html', { directory: root });
    }
    const server = createServer((request, response) => {
        void handleRequest(root, request, response).catch(() => {
            if (!response.headersSent)
                response.writeHead(500);
            response.end();
        });
    });
    await new Promise<void>((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', rejectListen);
            resolveListen();
        });
    });
    const address = server.address();
    if (address === null || typeof address === 'string') {
        server.close();
        throw new ConfigurationError('Unable to resolve local build-output server address');
    }
    return {
        url: `http://127.0.0.1:${address.port}/`,
        close: async () => await new Promise<void>((resolveClose, rejectClose) => {
            server.close((error) => {
                if (error !== undefined)
                    rejectClose(error);
                else
                    resolveClose();
            });
            server.closeAllConnections();
        }),
    };
}
