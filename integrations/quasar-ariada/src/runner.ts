// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/runner.js` and `dist/runner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn } from 'node:child_process';
import { AriadaInvocationError } from './errors.js';
import type { AriadaInvocation, AriadaInvocationResult, AriadaRunner } from './types.js';

const MAX_OUTPUT_BYTES = 2_000_000;
export function createProcessRunner(): AriadaRunner {
    return async (invocation) => runProcess(invocation);
}
async function runProcess(invocation: AriadaInvocation): Promise<AriadaInvocationResult> {
    return new Promise((resolveResult, reject) => {
        const child = spawn(invocation.command, [...invocation.args], {
            cwd: invocation.cwd,
            shell: false,
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        let settled = false;
        const timer = setTimeout(() => {
            child.kill('SIGKILL');
            finishReject(new AriadaInvocationError(`Ariada CLI timed out after ${invocation.timeoutMs}ms`, { stdout, stderr }));
        }, invocation.timeoutMs);
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
            stdout += chunk;
            enforceLimit();
        });
        child.stderr.on('data', (chunk) => {
            stderr += chunk;
            enforceLimit();
        });
        child.once('error', (error) => {
            finishReject(new AriadaInvocationError(`Unable to start Ariada CLI: ${error.message}`, { stdout, stderr }, { cause: error }));
        });
        child.once('close', (code, signal) => {
            if (code === null) {
                finishReject(new AriadaInvocationError(`Ariada CLI terminated by signal ${signal ?? 'unknown'}`, { stdout, stderr }));
                return;
            }
            finishResolve({ exitCode: code, stdout, stderr });
        });
        function enforceLimit() {
            if (Buffer.byteLength(stdout) + Buffer.byteLength(stderr) <= MAX_OUTPUT_BYTES)
                return;
            child.kill('SIGKILL');
            finishReject(new AriadaInvocationError('Ariada CLI output exceeded 2 MB', { stdout, stderr }));
        }
        function finishResolve(result: AriadaInvocationResult) {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolveResult(result);
        }
        function finishReject(error: AriadaInvocationError) {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            reject(error);
        }
    });
}