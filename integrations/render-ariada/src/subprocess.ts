// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/subprocess.js` and `dist/subprocess.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { spawn } from 'node:child_process';

import { RenderAriadaError } from './errors.js';
import type { ProcessRequest, ProcessResult, ProcessRunner } from './types.js';

export const runSubprocess: ProcessRunner = async (request: ProcessRequest) => await new Promise<ProcessResult>((resolve, reject) => {
    const child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        env: request.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let outputLimitExceeded = false;
    let timedOut = false;
    let settled = false;
    let forceKillTimer: NodeJS.Timeout | undefined;
    const capture = (destination: 'stdout' | 'stderr', chunk: Buffer) => {
        outputBytes += chunk.byteLength;
        if (outputBytes > request.maxOutputBytes) {
            outputLimitExceeded = true;
            child.kill('SIGTERM');
            return;
        }
        if (destination === 'stdout')
            stdout += chunk.toString('utf8');
        else
            stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', (chunk: Buffer) => capture('stdout', chunk));
    child.stderr.on('data', (chunk: Buffer) => capture('stderr', chunk));
    const timeout = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        forceKillTimer = setTimeout(() => child.kill('SIGKILL'), 5_000);
        forceKillTimer.unref();
    }, request.timeoutMs);
    timeout.unref();
    child.once('error', (error) => {
        if (settled)
            return;
        settled = true;
        clearTimeout(timeout);
        if (forceKillTimer !== undefined)
            clearTimeout(forceKillTimer);
        reject(new RenderAriadaError('E_SUBPROCESS_START', `Unable to start Ariada CLI: ${error.message}`, { command: request.command }, { cause: error }));
    });
    child.once('close', (exitCode, signal) => {
        if (settled)
            return;
        settled = true;
        clearTimeout(timeout);
        if (forceKillTimer !== undefined)
            clearTimeout(forceKillTimer);
        resolve({
            exitCode: exitCode ?? 3,
            signal,
            stdout,
            stderr,
            timedOut,
            outputLimitExceeded,
        });
    });
});
