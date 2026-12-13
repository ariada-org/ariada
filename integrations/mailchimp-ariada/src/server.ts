// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/server.js` and `dist/server.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, resolve } from 'node:path';

import { MailchimpAriadaError } from './errors.js';

const MAX_HTML_BYTES = 10 * 1024 * 1024;
const CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'";

async function loadExportedHtml(path: string): Promise<Buffer> {
    const absolutePath = resolve(path);
    if (!['.html', '.htm'].includes(extname(absolutePath).toLowerCase())) {
        throw new MailchimpAriadaError('FILE_INVALID', 'Exported campaign must use .html or .htm');
    }
    // One open, and both questions asked of the handle. Asking the path twice
    // — once with `stat` and once with `readFile` — leaves a gap in which the
    // name can come to mean a different file, and the size bound then vouches
    // for contents it never saw. (Recorded divergence from dist/, whose
    // recovered form asked twice; see the release registry.)
    const handle = await open(absolutePath, 'r').catch((error) => {
        throw new MailchimpAriadaError('FILE_INVALID', `Cannot stat exported HTML: ${absolutePath}`, { cause: error });
    });
    try {
        const metadata = await handle.stat().catch((error) => {
            throw new MailchimpAriadaError('FILE_INVALID', `Cannot stat exported HTML: ${absolutePath}`, { cause: error });
        });
        if (!metadata.isFile() || metadata.size === 0 || metadata.size > MAX_HTML_BYTES) {
            throw new MailchimpAriadaError('FILE_INVALID', `Exported campaign must be a non-empty file no larger than ${MAX_HTML_BYTES} bytes`);
        }
        const html = await handle.readFile();
        if (html.includes(0)) {
            throw new MailchimpAriadaError('FILE_INVALID', 'Exported campaign contains a NUL byte');
        }
        return html;
    }
    finally {
        await handle.close();
    }
}

function listen(server: Server): Promise<number> {
    return new Promise((resolvePort, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', reject);
            const address = server.address();
            if (address === null || typeof address === 'string') {
                reject(new MailchimpAriadaError('PROCESS_FAILED', 'Loopback server has no TCP address'));
                return;
            }
            resolvePort(address.port);
        });
    });
}

function close(server: Server): Promise<void> {
    return new Promise((resolveClose, reject) => {
        server.close((error) => (error ? reject(error) : resolveClose()));
    });
}

export async function withExportedHtmlServer<T>(path: string, callback: (url: string) => Promise<T>): Promise<T> {
    const html = await loadExportedHtml(path);
    const server = createServer((request, response) => {
        const method = request.method ?? 'GET';
        const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
        if ((method !== 'GET' && method !== 'HEAD') || requestUrl.pathname !== '/campaign.html') {
            response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end('Not found\n');
            return;
        }
        response.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': String(html.length),
            'Content-Security-Policy': CSP,
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': 'no-store',
        });
        response.end(method === 'HEAD' ? undefined : html);
    });
    const port = await listen(server);
    try {
        return await callback(`http://127.0.0.1:${port}/campaign.html`);
    }
    finally {
        await close(server);
    }
}
