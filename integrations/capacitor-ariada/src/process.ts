// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process.js` and `dist/process.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn } from 'node:child_process';

import { CapacitorAriadaError } from './errors.js';

export interface ProcessRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env?: Readonly<NodeJS.ProcessEnv>;
  readonly timeoutMs: number;
  readonly maxOutputBytes?: number;
}

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

const DEFAULT_MAX_OUTPUT_BYTES = 2 * 1024 * 1024;

export const runProcess: ProcessRunner = async (request) => new Promise((resolve, reject) => {
  const maxOutputBytes = request.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const child = spawn(request.command, [...request.args], {
    cwd: request.cwd,
    env: request.env ? { ...process.env, ...request.env } : process.env,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  let outputBytes = 0;
  let settled = false;
  const fail = (error: CapacitorAriadaError): void => {
    if (settled)
      return;
    settled = true;
    clearTimeout(timer);
    child.kill('SIGKILL');
    reject(error);
  };
  const capture = (destination: Buffer[], chunk: Buffer | string): void => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    outputBytes += buffer.byteLength;
    if (outputBytes > maxOutputBytes) {
      fail(new CapacitorAriadaError('PROCESS_FAILURE', `Subprocess output exceeded ${maxOutputBytes} bytes`));
      return;
    }
    destination.push(buffer);
  };
  child.stdout.on('data', (chunk: Buffer) => capture(stdout, chunk));
  child.stderr.on('data', (chunk: Buffer) => capture(stderr, chunk));
  child.once('error', (error: Error) => {
    fail(new CapacitorAriadaError('PROCESS_FAILURE', `Unable to start subprocess: ${error.message}`, {
      command: request.command,
    }));
  });
  const timer = setTimeout(() => {
    fail(new CapacitorAriadaError('PROCESS_FAILURE', `Subprocess exceeded the ${request.timeoutMs} ms timeout`));
  }, request.timeoutMs);
  child.once('close', (exitCode, signal) => {
    if (settled)
      return;
    settled = true;
    clearTimeout(timer);
    resolve({
      exitCode,
      signal,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
    });
  });
});
