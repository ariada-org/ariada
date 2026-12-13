// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/server.js` and `dist/server.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer, type Server, type ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { QuasarAriadaError } from './errors.js';
import type { ResolvedQuasarTarget } from './target.js';

export interface ServedTarget {
    url: string;
    close(): Promise<void>;
}
type SsrChild = ChildProcessByStdio<null, Readable, Readable>;
const LOOPBACK = '127.0.0.1';
const MAX_SERVER_LOG_BYTES = 1_000_000;
export async function serveQuasarTarget(target: Exclude<ResolvedQuasarTarget, {
    kind: 'url';
}>, startupTimeoutMs: number = 15_000): Promise<ServedTarget> {
    return target.kind === 'static'
        ? serveStaticOutput(target.outputDir)
        : startSsrOutput(target.outputDir, target.entryPath, startupTimeoutMs);
}
async function serveStaticOutput(outputDir: string): Promise<ServedTarget> {
    const root = await realpath(outputDir);
    const server = createServer((request, response) => {
        void handleStaticRequest(root, request.method ?? 'GET', request.url ?? '/', response);
    });
    const port = await listenLoopback(server);
    return {
        url: `http://${LOOPBACK}:${port}/`,
        close: () => closeHttpServer(server),
    };
}
async function handleStaticRequest(root: string, method: string, rawUrl: string, response: ServerResponse): Promise<void> {
    setSecurityHeaders(response);
    if (method !== 'GET' && method !== 'HEAD') {
        response.statusCode = 405;
        response.setHeader('allow', 'GET, HEAD');
        response.end('Method not allowed');
        return;
    }
    try {
        const requestUrl = new URL(rawUrl, `http://${LOOPBACK}`);
        const filePath = await resolveStaticFile(root, requestUrl.pathname);
        const metadata = await stat(filePath);
        response.statusCode = 200;
        response.setHeader('content-type', contentType(filePath));
        response.setHeader('content-length', String(metadata.size));
        if (method === 'HEAD') {
            response.end();
            return;
        }
        await pipeline(createReadStream(filePath), response);
    }
    catch (error) {
        if (!response.headersSent)
            response.statusCode = error instanceof StaticNotFoundError ? 404 : 500;
        response.end(response.statusCode === 404 ? 'Not found' : 'Server error');
    }
}
async function resolveStaticFile(root: string, pathname: string): Promise<string> {
    let decoded;
    try {
        decoded = decodeURIComponent(pathname);
    }
    catch {
        throw new StaticNotFoundError();
    }
    if (decoded.includes('\0') || decoded.includes('\\'))
        throw new StaticNotFoundError();
    const relativePath = decoded.replace(/^\/+/, '');
    const lexical = resolve(root, relativePath);
    if (lexical !== root && !lexical.startsWith(`${root}${sep}`))
        throw new StaticNotFoundError();
    let candidate = lexical;
    const metadata = await stat(candidate).catch(() => undefined);
    if (metadata?.isDirectory())
        candidate = resolve(candidate, 'index.html');
    if (!metadata && extname(relativePath) === '')
        candidate = resolve(root, 'index.html');
    const canonical = await realpath(candidate).catch(() => undefined);
    if (canonical === undefined || !canonical.startsWith(`${root}${sep}`))
        throw new StaticNotFoundError();
    if (!(await stat(canonical)).isFile())
        throw new StaticNotFoundError();
    return canonical;
}
async function startSsrOutput(outputDir: string, entryPath: string, startupTimeoutMs: number): Promise<ServedTarget> {
    const reservation = createServer();
    const port = await listenLoopback(reservation);
    await closeHttpServer(reservation);
    const preloadUrl = new URL('../loopback-preload.mjs', import.meta.url);
    const child = spawn(process.execPath, ['--import', preloadUrl.href, entryPath], {
        cwd: outputDir,
        env: {
            ...process.env,
            ARIADA_QUASAR_SSR_PORT: String(port),
            HOST: LOOPBACK,
            HOSTNAME: LOOPBACK,
            PORT: String(port),
            NODE_ENV: 'production',
        },
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
    });
    const logs = captureChildLogs(child);
    try {
        await waitUntilReady(child, `http://${LOOPBACK}:${port}/`, startupTimeoutMs, logs);
    }
    catch (error) {
        await stopChild(child);
        throw error;
    }
    return {
        url: `http://${LOOPBACK}:${port}/`,
        close: () => stopChild(child),
    };
}
function captureChildLogs(child: SsrChild): { stdout: string; stderr: string; error?: Error } {
    const logs: { stdout: string; stderr: string; error?: Error } = { stdout: '', stderr: '' };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
        logs.stdout = appendBounded(logs.stdout, chunk);
    });
    child.stderr.on('data', (chunk) => {
        logs.stderr = appendBounded(logs.stderr, chunk);
    });
    child.once('error', (error) => {
        logs.error = error;
    });
    return logs;
}
async function waitUntilReady(child: SsrChild, url: string, timeoutMs: number, logs: { stdout: string; stderr: string; error?: Error }): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (logs.error !== undefined) {
            throw new QuasarAriadaError('E_SERVE', `Quasar SSR process failed to start: ${logs.error.message}`);
        }
        if (child.exitCode !== null) {
            throw new QuasarAriadaError('E_SERVE', `Quasar SSR process exited before serving (code ${child.exitCode}): ${logs.stderr.trim()}`);
        }
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(500), redirect: 'manual' });
            await response.body?.cancel();
            return;
        }
        catch {
            await delay(100);
        }
    }
    throw new QuasarAriadaError('E_SERVE', `Quasar SSR output did not become ready within ${timeoutMs}ms: ${logs.stderr.trim()}`);
}
async function listenLoopback(server: Server): Promise<number> {
    await new Promise<void>((resolveListen, reject) => {
        server.once('error', reject);
        server.listen(0, LOOPBACK, () => resolveListen());
    });
    const address = server.address();
    if (typeof address !== 'object' || address === null || address.address !== LOOPBACK) {
        await closeHttpServer(server);
        throw new QuasarAriadaError('E_SERVE', 'Failed to bind a loopback-only server');
    }
    return address.port;
}
async function closeHttpServer(server: Server): Promise<void> {
    if (!server.listening)
        return;
    server.closeAllConnections();
    await new Promise<void>((resolveClose, reject) => {
        server.close((error) => (error ? reject(error) : resolveClose()));
    });
}
async function stopChild(child: SsrChild): Promise<void> {
    if (child.exitCode !== null)
        return;
    child.kill('SIGTERM');
    const stopped = await Promise.race([
        new Promise((resolveExit) => child.once('exit', () => resolveExit(true))),
        delay(2_000).then(() => false),
    ]);
    if (!stopped && child.exitCode === null)
        child.kill('SIGKILL');
}
function setSecurityHeaders(response: ServerResponse): void {
    response.setHeader('cache-control', 'no-store');
    response.setHeader('content-security-policy', "default-src 'self' data:; object-src 'none'; frame-ancestors 'none'");
    response.setHeader('referrer-policy', 'no-referrer');
    response.setHeader('x-content-type-options', 'nosniff');
}
function contentType(path: string): string {
    const extension = extname(path).toLowerCase();
    if (extension === '.html')
        return 'text/html; charset=utf-8';
    if (extension === '.css')
        return 'text/css; charset=utf-8';
    if (extension === '.js' || extension === '.mjs')
        return 'text/javascript; charset=utf-8';
    if (extension === '.json' || extension === '.webmanifest')
        return 'application/json; charset=utf-8';
    if (extension === '.svg')
        return 'image/svg+xml';
    if (extension === '.png')
        return 'image/png';
    if (extension === '.jpg' || extension === '.jpeg')
        return 'image/jpeg';
    if (extension === '.woff2')
        return 'font/woff2';
    return 'application/octet-stream';
}
function appendBounded(current: string, chunk: string): string {
    const combined = current + chunk;
    return Buffer.byteLength(combined) <= MAX_SERVER_LOG_BYTES
        ? combined
        : combined.slice(combined.length - MAX_SERVER_LOG_BYTES);
}
function delay(ms: number): Promise<void> {
    return new Promise<void>((resolveDelay) => setTimeout(resolveDelay, ms));
}
class StaticNotFoundError extends Error {
}