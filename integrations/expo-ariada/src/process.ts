// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process.js` and `dist/process.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn } from 'node:child_process';

export interface ProcessRequest {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly timeoutMs: number;
    readonly maxOutputBytes?: number;
    readonly env?: NodeJS.ProcessEnv;
}

export interface ProcessResult {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

/** Shell-free default subprocess boundary. Inject a ProcessRunner in tests. */
export const runProcess: ProcessRunner = async (request) => new Promise((resolveResult, rejectResult) => {
    const maxOutputBytes = request.maxOutputBytes ?? 1_048_576;
    const child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        env: request.env ?? process.env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let outputBytes = 0;
    let terminalError: Error | undefined;
    const collect = (target: Buffer[], chunk: Buffer): void => {
        outputBytes += chunk.byteLength;
        if (outputBytes > maxOutputBytes) {
            terminalError = new Error(`Subprocess output exceeded ${maxOutputBytes} bytes`);
            child.kill('SIGKILL');
            return;
        }
        target.push(chunk);
    };
    child.stdout.on('data', (chunk) => collect(stdout, chunk));
    child.stderr.on('data', (chunk) => collect(stderr, chunk));
    child.once('error', (error) => {
        terminalError = error;
    });
    const timer = setTimeout(() => {
        terminalError = new Error(`Subprocess timed out after ${request.timeoutMs} ms`);
        child.kill('SIGKILL');
    }, request.timeoutMs);
    timer.unref();
    child.once('close', (exitCode, signal) => {
        clearTimeout(timer);
        if (terminalError) {
            rejectResult(terminalError);
            return;
        }
        resolveResult({
            exitCode,
            signal,
            stdout: Buffer.concat(stdout).toString('utf8'),
            stderr: Buffer.concat(stderr).toString('utf8'),
        });
    });
});
