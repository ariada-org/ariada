// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/server.js` and `dist/server.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';

import { LitmusAriadaError } from './errors.js';

export const MAX_EMAIL_HTML_BYTES = 10 * 1024 * 1024;

export function validateEmailHtml(value: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new LitmusAriadaError('INVALID_INPUT', 'Email HTML must be a non-empty string');
    }
    if (Buffer.byteLength(value, 'utf8') > MAX_EMAIL_HTML_BYTES) {
        throw new LitmusAriadaError('INVALID_INPUT', `Email HTML exceeds ${MAX_EMAIL_HTML_BYTES} bytes`);
    }
    if (value.includes('\0')) {
        throw new LitmusAriadaError('INVALID_INPUT', 'Email HTML must not contain NUL bytes');
    }
    return value;
}

function listen(server: Server): Promise<number> {
    return new Promise((resolve, reject) => {
        const onError = (error: Error) => reject(error);
        server.once('error', onError);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', onError);
            const address = server.address();
            if (address === null || typeof address === 'string') {
                reject(new Error('Loopback server did not receive a TCP address'));
                return;
            }
            resolve(address.port);
        });
    });
}

function close(server: Server): Promise<void> {
    return new Promise((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
        server.closeAllConnections();
    });
}

export async function withEmailHtmlServer<T>(rawHtml: string, operation: (targetUrl: string) => Promise<T>): Promise<T> {
    const html = validateEmailHtml(rawHtml);
    const token = randomBytes(24).toString('hex');
    const pathname = `/${token}/email.html`;
    const server = createServer((request, response) => {
        if ((request.method !== 'GET' && request.method !== 'HEAD') || request.url !== pathname) {
            response.writeHead(404, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' });
            response.end('Not found');
            return;
        }
        response.writeHead(200, {
            'Cache-Control': 'no-store',
            'Content-Security-Policy': "default-src 'none'; base-uri 'none'; connect-src 'none'; font-src data:; form-action 'none'; frame-src 'none'; img-src data: cid:; media-src 'none'; object-src 'none'; script-src 'none'; style-src 'unsafe-inline'",
            'Content-Type': 'text/html; charset=utf-8',
            'Cross-Origin-Resource-Policy': 'same-origin',
            'Referrer-Policy': 'no-referrer',
            'X-Content-Type-Options': 'nosniff',
        });
        response.end(request.method === 'HEAD' ? undefined : html);
    });
    let port: number;
    try {
        port = await listen(server);
    }
    catch (error) {
        throw new LitmusAriadaError('SCANNER_FAILED', 'Unable to start raw-email loopback transport', { cause: error });
    }
    try {
        return await operation(`http://127.0.0.1:${port}${pathname}`);
    }
    finally {
        await close(server);
    }
}
