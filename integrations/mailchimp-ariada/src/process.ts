// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process.js` and `dist/process.d.ts`. The source this
// was built from was never committed; the compiled output is `tsc` with the
// types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MailchimpAriadaError } from './errors.js';
import { readCliScan } from './report.js';
import type { CliScanEnvelope, ScannerRunRequest } from './types.js';

export interface ScannerInvocation {
    readonly command: string;
    readonly prefixArgs?: readonly string[];
    readonly env?: Readonly<Record<string, string>>;
}

const MAX_CAPTURE_BYTES = 1024 * 1024;

export function installedScannerInvocation(): ScannerInvocation {
    return {
        command: process.execPath,
        prefixArgs: [fileURLToPath(new URL('./scanner-entry.js', import.meta.url))],
    };
}

function runProcess(invocation: ScannerInvocation, args: string[], timeoutMs: number): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
        const child = spawn(invocation.command, [...(invocation.prefixArgs ?? []), ...args], {
            shell: false,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env, ...invocation.env },
        });
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        let outputBytes = 0;
        let timedOut = false;
        let exceededOutputLimit = false;
        let settled = false;
        const capture = (chunks: Buffer[], chunk: Buffer) => {
            outputBytes += chunk.length;
            if (outputBytes > MAX_CAPTURE_BYTES) {
                exceededOutputLimit = true;
                child.kill('SIGKILL');
                return;
            }
            chunks.push(chunk);
        };
        child.stdout.on('data', (chunk) => capture(stdout, chunk));
        child.stderr.on('data', (chunk) => capture(stderr, chunk));
        const timeout = setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
            setTimeout(() => child.kill('SIGKILL'), 1_000).unref();
        }, timeoutMs);
        timeout.unref();
        child.once('error', (error) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timeout);
            reject(new MailchimpAriadaError('PROCESS_FAILED', `Cannot start Ariada scanner process ${JSON.stringify(invocation.command)}: ${error.message}`, { cause: error }));
        });
        child.once('close', (exitCode, signal) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timeout);
            if (timedOut) {
                reject(new MailchimpAriadaError('PROCESS_TIMEOUT', `Ariada scanner exceeded the ${timeoutMs} ms process timeout`));
                return;
            }
            if (exceededOutputLimit) {
                reject(new MailchimpAriadaError('PROCESS_OUTPUT_LIMIT', `Ariada scanner emitted more than ${MAX_CAPTURE_BYTES} bytes on stdout/stderr`));
                return;
            }
            if (exitCode === null) {
                reject(new MailchimpAriadaError('PROCESS_FAILED', `Ariada scanner ended without an exit code (signal: ${signal ?? 'unknown'})`));
                return;
            }
            resolve({
                exitCode,
                stdout: Buffer.concat(stdout).toString('utf8'),
                stderr: Buffer.concat(stderr).toString('utf8'),
            });
        });
    });
}

export async function runAriadaScanner(request: ScannerRunRequest, invocation: ScannerInvocation = installedScannerInvocation()): Promise<CliScanEnvelope> {
    const outputDir = await mkdtemp(join(tmpdir(), 'mailchimp-ariada-'));
    try {
        const args = [
            request.targetUrl,
            '--output-dir',
            outputDir,
            '--browser',
            request.browser,
            '--severity-threshold',
            request.severityThreshold,
            '--timeout-ms',
            String(request.navigationTimeoutMs),
            ...(request.allowLoopback ? ['--allow-loopback'] : []),
        ];
        const result = await runProcess(invocation, args, request.processTimeoutMs);
        if (result.exitCode !== 0 && result.exitCode !== 1) {
            const detail = result.stderr.trim() || result.stdout.trim() || 'no diagnostic output';
            throw new MailchimpAriadaError('PROCESS_FAILED', `Ariada scanner exited ${result.exitCode}: ${detail}`);
        }
        const report = await readCliScan(join(outputDir, 'scan.json'), request.targetUrl);
        if (report.exitCode !== result.exitCode) {
            throw new MailchimpAriadaError('REPORT_INVALID', `$.exitCode: report value ${report.exitCode} does not match process exit ${result.exitCode}`);
        }
        return report;
    }
    finally {
        await rm(outputDir, { recursive: true, force: true });
    }
}
