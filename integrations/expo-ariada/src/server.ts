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

import { open } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

export interface StaticExportServer {
    readonly url: string;
    close(): Promise<void>;
}

const LOOPBACK_HOST = '127.0.0.1';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
    '.css': 'text/css; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.ico': 'image/x-icon',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
};

function send(response: ServerResponse, status: number, body: string): void {
    response.writeHead(status, {
        'content-type': 'text/plain; charset=utf-8',
        'cache-control': 'no-store',
    });
    response.end(body);
}

async function readOpenedFile(path: string): Promise<Buffer> {
    const handle = await open(path, 'r');
    try {
        await handle.stat();
        return await handle.readFile();
    }
    finally {
        await handle.close();
    }
}

function isInsideRoot(root: string, filePath: string): boolean {
    return filePath === root || filePath.startsWith(`${root}${sep}`);
}

function isNotFoundError(error: unknown): boolean {
    return typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error.code === 'ENOENT' || error.code === 'EISDIR');
}

async function servePath(root: string, requestUrl: string, method: string, response: ServerResponse): Promise<void> {
    if (method !== 'GET' && method !== 'HEAD') {
        response.setHeader('allow', 'GET, HEAD');
        send(response, 405, 'Method not allowed');
        return;
    }
    let pathname;
    try {
        pathname = decodeURIComponent(new URL(requestUrl, 'http://localhost').pathname);
    }
    catch {
        send(response, 400, 'Invalid URL');
        return;
    }
    const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    let filePath = resolve(root, relativePath);
    if (!isInsideRoot(root, filePath)) {
        send(response, 403, 'Forbidden');
        return;
    }
    try {
        // One open, and the question about its kind asked of the handle. Asking
        // the path twice — once with `stat` for its kind, once with `readFile`
        // for its bytes — leaves a gap in which the name can come to mean a
        // different file, and the answer to the first question then vouches for
        // the second one's contents. (Recorded divergence from dist/, whose
        // recovered form asked twice; see the release registry.)
        const handle = await open(filePath, 'r');
        let body: Buffer;
        try {
            const fileStats = await handle.stat();
            if (fileStats.isDirectory()) {
                filePath = resolve(filePath, 'index.html');
                if (!isInsideRoot(root, filePath)) {
                    send(response, 403, 'Forbidden');
                    return;
                }
                body = await readOpenedFile(filePath);
            }
            else {
                body = await handle.readFile();
            }
        }
        finally {
            await handle.close();
        }
        response.writeHead(200, {
            'content-type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
            'content-length': body.byteLength,
            'cache-control': 'no-store',
        });
        response.end(method === 'HEAD' ? undefined : body);
    }
    catch (error) {
        if (isNotFoundError(error)) {
            send(response, 404, 'Not found');
            return;
        }
        throw error;
    }
}

export async function serveExpoWebExport(directory: string): Promise<StaticExportServer> {
    const root = resolve(directory);
    const server = createServer((request, response) => {
        void servePath(root, request.url ?? '/', request.method ?? 'GET', response).catch((error) => {
            if (!response.headersSent) {
                send(response, 500, 'Internal server error');
            }
            else {
                response.destroy(error instanceof Error ? error : undefined);
            }
        });
    });
    await new Promise<void>((resolveListen, rejectListen) => {
        const onError = (error: Error): void => rejectListen(error);
        server.once('error', onError);
        server.listen(0, LOOPBACK_HOST, () => {
            server.off('error', onError);
            resolveListen();
        });
    });
    const address = server.address();
    if (address === null || typeof address === 'string') {
        server.close();
        throw new Error('Unable to determine the Expo export server address');
    }
    return {
        url: `http://${LOOPBACK_HOST}:${address.port}/`,
        close: async () => {
            server.closeAllConnections();
            await new Promise<void>((resolveClose, rejectClose) => {
                server.close((error) => {
                    if (error)
                        rejectClose(error);
                    else
                        resolveClose();
                });
            });
        },
    };
}
