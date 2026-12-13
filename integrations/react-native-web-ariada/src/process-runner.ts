// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process-runner.js` and `dist/process-runner.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

import { spawn } from 'node:child_process';

import type { ProcessInvocation, ProcessResult, ProcessRunner } from './types.js';

export class SpawnProcessRunner implements ProcessRunner {
  async run(invocation: ProcessInvocation): Promise<ProcessResult> {
    return await new Promise<ProcessResult>((resolve, reject) => {
      const child = spawn(invocation.executable, [...invocation.args], {
        cwd: invocation.cwd,
        env: invocation.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stdout = '';
      let stderr = '';
      let outputBytes = 0;
      let settled = false;
      const finishWithError = (error: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        child.kill('SIGKILL');
        reject(error);
      };
      const append = (stream: 'stdout' | 'stderr', chunk: Buffer) => {
        outputBytes += chunk.byteLength;
        if (outputBytes > invocation.maxOutputBytes) {
          finishWithError(
            new Error(`@ariada-org/cli output exceeded ${invocation.maxOutputBytes} bytes`),
          );
          return;
        }
        if (stream === 'stdout') stdout += chunk.toString('utf8');
        else stderr += chunk.toString('utf8');
      };
      child.stdout.on('data', (chunk: Buffer) => append('stdout', chunk));
      child.stderr.on('data', (chunk: Buffer) => append('stderr', chunk));
      child.once('error', (error: Error) => finishWithError(error));
      child.once('close', (exitCode: number | null, signal: NodeJS.Signals | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (exitCode === null) {
          reject(
            new Error(
              `@ariada-org/cli terminated without an exit code${signal === null ? '' : ` (${signal})`}`,
            ),
          );
          return;
        }
        resolve({ exitCode, stdout, stderr });
      });
      const timer = setTimeout(() => {
        finishWithError(
          new Error(`@ariada-org/cli exceeded outer timeout of ${invocation.timeoutMs}ms`),
        );
      }, invocation.timeoutMs);
      timer.unref();
    });
  }
}
