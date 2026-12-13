// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/runner.js` and `dist/runner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { createServer, type Server } from 'node:http';
import { constants as fsConstants, mkdir, open, rm, type FileHandle } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { classifyKitUrl, KitTargetError, type KitSurface } from './kit.js';
import { parseCliScan, type CliScanReport } from './report.js';

export type AriadaBrowser = 'chromium' | 'firefox' | 'webkit';
export type SeverityThreshold = 'minor' | 'moderate' | 'serious' | 'critical';

export interface KitScanOptions {
    readonly outputDir?: string;
    readonly browser?: AriadaBrowser;
    readonly severityThreshold?: SeverityThreshold;
    readonly timeoutMs?: number;
    readonly allowCustomDomain?: boolean;
}

export type KitScanSource = {
    readonly kind: 'url';
    readonly value: string;
} | {
    readonly kind: 'html-export';
    readonly value: string;
};

export interface KitScanOutcome {
    readonly recipe: 'kit-landing-newsletter';
    readonly source: KitScanSource;
    readonly surface: KitSurface;
    readonly report: CliScanReport;
}

interface NormalizedOptions {
    readonly outputDir: string;
    readonly browser: AriadaBrowser;
    readonly severityThreshold: SeverityThreshold;
    readonly timeoutMs: number;
    readonly allowCustomDomain: boolean;
}

interface ProcessResult {
    readonly code: number;
    readonly stdout: string;
    readonly stderr: string;
}

const DEFAULT_WORKER_PATH = fileURLToPath(new URL('./scanner-worker.js', import.meta.url));
const MAX_PROCESS_OUTPUT_BYTES = 1024 * 1024;
const MAX_REPORT_BYTES = 8 * 1024 * 1024;
const MAX_HTML_BYTES = 10 * 1024 * 1024;

export class ScannerProcessError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ScannerProcessError';
    }
}

function normalizeOptions(options: KitScanOptions): NormalizedOptions {
    const timeoutMs = options.timeoutMs ?? 30_000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300_000) {
        throw new KitTargetError('timeoutMs must be an integer from 100 through 300000.');
    }
    return {
        outputDir: resolve(options.outputDir ?? 'ariada-kit-output'),
        browser: options.browser ?? 'chromium',
        severityThreshold: options.severityThreshold ?? 'moderate',
        timeoutMs,
        allowCustomDomain: options.allowCustomDomain ?? false,
    };
}

async function runScannerProcess(url: string, options: NormalizedOptions, workerPath: string): Promise<ProcessResult> {
    const args = [
        workerPath,
        url,
        '--output-dir',
        options.outputDir,
        '--browser',
        options.browser,
        '--severity-threshold',
        options.severityThreshold,
        '--timeout-ms',
        String(options.timeoutMs),
    ];
    return new Promise<ProcessResult>((resolvePromise, reject) => {
        const child = spawn(process.execPath, args, {
            cwd: process.cwd(),
            env: process.env,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        let bytes = 0;
        let settled = false;
        const timer = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            child.kill('SIGKILL');
            reject(new ScannerProcessError(`Ariada scanner exceeded ${options.timeoutMs + 10_000} ms.`));
        }, options.timeoutMs + 10_000);
        const collect = (stream: 'stdout' | 'stderr', chunk: Buffer): void => {
            if (settled)
                return;
            bytes += chunk.byteLength;
            if (bytes > MAX_PROCESS_OUTPUT_BYTES) {
                settled = true;
                clearTimeout(timer);
                child.kill('SIGKILL');
                reject(new ScannerProcessError('Ariada scanner output exceeded 1 MiB.'));
                return;
            }
            if (stream === 'stdout')
                stdout += chunk.toString('utf8');
            else
                stderr += chunk.toString('utf8');
        };
        child.stdout.on('data', (chunk: Buffer) => collect('stdout', chunk));
        child.stderr.on('data', (chunk: Buffer) => collect('stderr', chunk));
        child.once('error', (error: Error) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            reject(new ScannerProcessError(`Unable to start Ariada scanner: ${error.message}`));
        });
        child.once('close', (code: number | null, signal: NodeJS.Signals | null) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            if (code !== 0 && code !== 1) {
                const detail = stderr.trim() || stdout.trim() || `signal ${signal ?? 'none'}`;
                reject(new ScannerProcessError(`Ariada scanner exited ${code ?? 'without a code'}: ${detail}`));
                return;
            }
            resolvePromise({ code, stdout, stderr });
        });
    });
}

async function readReport(outputDir: string): Promise<CliScanReport> {
    const reportPath = resolve(outputDir, 'scan.json');
    // One open, and both questions asked of the handle: the kind and size
    // checks and the bytes must come from the same opened file, not from an
    // `lstat` of the path followed by a `readFile` of the path again. The
    // no-follow flag keeps the refusal of a symlink that `lstat` gave.
    // (Recorded divergence from dist/, whose recovered form asked the path
    // twice; see the release registry.)
    let handle: FileHandle;
    try {
        handle = await open(reportPath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ELOOP') {
            throw new ScannerProcessError('Ariada scan.json must be a regular, non-symlink file.');
        }
        throw new ScannerProcessError(`Ariada did not produce ${reportPath}: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
        const metadata = await handle.stat();
        if (!metadata.isFile()) {
            throw new ScannerProcessError('Ariada scan.json must be a regular, non-symlink file.');
        }
        if (metadata.size === 0 || metadata.size > MAX_REPORT_BYTES) {
            throw new ScannerProcessError('Ariada scan.json must contain 1 byte through 8 MiB.');
        }
        return parseCliScan(await handle.readFile('utf8'));
    }
    finally {
        await handle.close();
    }
}

async function executeUrl(url: string, options: NormalizedOptions, workerPath: string): Promise<CliScanReport> {
    await mkdir(options.outputDir, { recursive: true });
    await rm(resolve(options.outputDir, 'scan.json'), { force: true });
    const processResult = await runScannerProcess(url, options, workerPath);
    const report = await readReport(options.outputDir);
    if (report.url !== url)
        throw new ScannerProcessError('Ariada report URL does not match the invoked target.');
    if (report.exitCode !== processResult.code) {
        throw new ScannerProcessError('Ariada process exit code does not match scan.json.');
    }
    return report;
}

async function loadHtmlExport(path: string): Promise<{ absolutePath: string; html: Buffer }> {
    const absolutePath = resolve(path);
    if (!/\.html?$/iu.test(absolutePath))
        throw new KitTargetError('Broadcast export path must end in .html or .htm.');
    // One open, and both questions asked of the handle, as in `readReport`
    // above: the kind, the size bound and the bytes are the opened file's,
    // with the no-follow flag keeping the symlink refusal `lstat` gave.
    // (Recorded divergence from dist/, whose recovered form asked the path
    // twice; see the release registry.)
    let handle: FileHandle;
    try {
        handle = await open(absolutePath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    }
    catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ELOOP') {
            throw new KitTargetError('Broadcast HTML export must be a regular, non-symlink file.');
        }
        throw new KitTargetError(`Cannot read broadcast HTML export: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
        const metadata = await handle.stat();
        if (!metadata.isFile()) {
            throw new KitTargetError('Broadcast HTML export must be a regular, non-symlink file.');
        }
        if (metadata.size === 0 || metadata.size > MAX_HTML_BYTES) {
            throw new KitTargetError('Broadcast HTML export must contain 1 byte through 10 MiB.');
        }
        const html = await handle.readFile();
        const sample = html.subarray(0, Math.min(html.length, 64 * 1024)).toString('utf8');
        if (sample.includes('\0') || !/<(?:!doctype|html|head|body|main|table|div|p)\b/iu.test(sample)) {
            throw new KitTargetError('Broadcast export does not look like HTML.');
        }
        return { absolutePath, html };
    }
    finally {
        await handle.close();
    }
}

async function closeServer(server: Server): Promise<void> {
    server.closeAllConnections();
    await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
}

async function serveHtml(html: Buffer): Promise<{ url: string; close: () => Promise<void> }> {
    const route = '/kit-broadcast-export.html';
    const server = createServer((request, response) => {
        const requestPath = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
        if ((request.method !== 'GET' && request.method !== 'HEAD') || requestPath !== route) {
            response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
            response.end('Not found');
            return;
        }
        response.writeHead(200, {
            'cache-control': 'no-store',
            'content-length': String(html.byteLength),
            'content-type': 'text/html; charset=utf-8',
            'referrer-policy': 'no-referrer',
        });
        response.end(request.method === 'HEAD' ? undefined : html);
    });
    await new Promise<void>((resolvePromise, reject) => {
        const onError = (error: Error): void => reject(error);
        server.once('error', onError);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', onError);
            resolvePromise();
        });
    });
    const address = server.address();
    if (address === null || typeof address === 'string') {
        await closeServer(server);
        throw new ScannerProcessError('Unable to determine loopback export server port.');
    }
    return {
        url: `http://127.0.0.1:${address.port}${route}`,
        close: () => closeServer(server),
    };
}

export async function scanKitTargetWithWorker(target: string, options: KitScanOptions, workerPath: string): Promise<KitScanOutcome> {
    if (target.trim() === '')
        throw new KitTargetError('A URL or exported HTML path is required.');
    const normalized = normalizeOptions(options);
    if (/^https?:\/\//iu.test(target)) {
        const classified = classifyKitUrl(target, normalized.allowCustomDomain);
        const url = classified.url.href;
        return {
            recipe: 'kit-landing-newsletter',
            source: { kind: 'url', value: url },
            surface: classified.surface,
            report: await executeUrl(url, normalized, workerPath),
        };
    }
    if (/^[a-z][a-z\d+.-]*:/iu.test(target)) {
        throw new KitTargetError('Only http(s) URLs or local HTML paths are supported.');
    }
    const exported = await loadHtmlExport(target);
    const server = await serveHtml(exported.html);
    try {
        return {
            recipe: 'kit-landing-newsletter',
            source: { kind: 'html-export', value: exported.absolutePath },
            surface: 'broadcast-export',
            report: await executeUrl(server.url, normalized, workerPath),
        };
    }
    finally {
        await server.close();
    }
}

export function scanKitTarget(target: string, options: KitScanOptions = {}): Promise<KitScanOutcome> {
    return scanKitTargetWithWorker(target, options, DEFAULT_WORKER_PATH);
}
