// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process.js` and `dist/process.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LitmusAriadaError } from './errors.js';
import { readCliScan } from './report.js';
import type { CliScanEnvelope, NormalizedScanOptions } from './types.js';

export interface ProcessRequest {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly shell: false;
    readonly timeoutMs: number;
    readonly outputLimitBytes: number;
}

export interface ProcessResult {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

export interface ScannerRequest extends NormalizedScanOptions {
    readonly targetUrl: string;
    readonly outputDirectory: string;
    readonly runner?: ProcessRunner;
}

export const spawnProcess: ProcessRunner = async (request) => await new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        env: request.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let capturedBytes = 0;
    let settled = false;
    const finishError = (error: Error) => {
        if (settled)
            return;
        settled = true;
        clearTimeout(timer);
        child.kill('SIGKILL');
        rejectProcess(error);
    };
    const capture = (destination: Buffer[], chunk: Buffer) => {
        if (settled)
            return;
        capturedBytes += chunk.byteLength;
        if (capturedBytes > request.outputLimitBytes) {
            finishError(new LitmusAriadaError('SCANNER_FAILED', `Scanner output exceeded ${request.outputLimitBytes} bytes`));
            return;
        }
        destination.push(chunk);
    };
    child.stdout.on('data', (chunk) => capture(stdout, chunk));
    child.stderr.on('data', (chunk) => capture(stderr, chunk));
    child.once('error', (error) => finishError(new LitmusAriadaError('SCANNER_FAILED', `Unable to start scanner: ${error.message}`, { cause: error })));
    child.once('close', (exitCode, signal) => {
        if (settled)
            return;
        settled = true;
        clearTimeout(timer);
        resolveProcess({
            exitCode,
            signal,
            stdout: Buffer.concat(stdout).toString('utf8'),
            stderr: Buffer.concat(stderr).toString('utf8'),
        });
    });
    const timer = setTimeout(() => {
        finishError(new LitmusAriadaError('SCANNER_TIMEOUT', `Scanner exceeded ${request.timeoutMs} ms`));
    }, request.timeoutMs);
    timer.unref();
});

export function buildScannerProcessRequest(request: ScannerRequest): ProcessRequest {
    const worker = fileURLToPath(new URL('./scanner-worker.js', import.meta.url));
    return {
        command: process.execPath,
        args: [
            worker,
            request.targetUrl,
            resolve(request.outputDirectory),
            request.browser,
            request.severityThreshold,
            String(request.navigationTimeoutMs),
        ],
        cwd: resolve(request.outputDirectory),
        env: {
            ...process.env,
            NO_COLOR: '1',
            PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
            ...(request.browserChannel === undefined
                ? {}
                : { LITMUS_ARIADA_BROWSER_CHANNEL: request.browserChannel }),
        },
        shell: false,
        timeoutMs: request.processTimeoutMs,
        outputLimitBytes: 1024 * 1024,
    };
}

function diagnostic(result: ProcessResult): string {
    const value = (result.stderr.trim() || result.stdout.trim() || 'no diagnostics').replace(/\s+/g, ' ');
    return value.length <= 800 ? value : `${value.slice(0, 797)}...`;
}

export async function invokeAriadaScanner(request: ScannerRequest): Promise<CliScanEnvelope> {
    const outputDirectory = resolve(request.outputDirectory);
    const artifact = join(outputDirectory, 'scan.json');
    await mkdir(outputDirectory, { recursive: true });
    await rm(artifact, { force: true });
    const runner = request.runner ?? spawnProcess;
    const result = await runner(buildScannerProcessRequest({ ...request, outputDirectory }));
    if (result.signal !== null || (result.exitCode !== 0 && result.exitCode !== 1)) {
        throw new LitmusAriadaError('SCANNER_FAILED', `Ariada scanner exited ${String(result.exitCode)}: ${diagnostic(result)}`);
    }
    const envelope = await readCliScan(artifact, request.targetUrl);
    if (envelope.exitCode !== result.exitCode) {
        throw new LitmusAriadaError('REPORT_INVALID', `Scanner exit ${result.exitCode} does not match report exit ${envelope.exitCode}`);
    }
    return envelope;
}
