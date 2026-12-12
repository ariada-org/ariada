// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process.js` and `dist/process.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { ElectronAriadaError } from './errors.js';
import type { AriadaInvocation, ProcessRequest, ProcessResult } from './types.js';

const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024;

export function spawnProcess(request: ProcessRequest): Promise<ProcessResult> {
  return new Promise<ProcessResult>((resolveResult, reject) => {
    const child = spawn(request.command, [...request.args], {
      cwd: request.cwd,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let timedOut = false;
    let outputExceeded = false;
    let settled = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, request.timeoutMs);
    timeout.unref();
    const forceKill = setTimeout(() => {
      if (timedOut || outputExceeded) child.kill('SIGKILL');
    }, request.timeoutMs + 1000);
    forceKill.unref();
    const collect = (stream: 'stdout' | 'stderr', chunk: Buffer): void => {
      outputBytes += chunk.byteLength;
      if (outputBytes > request.maxOutputBytes) {
        outputExceeded = true;
        child.kill('SIGTERM');
        return;
      }
      if (stream === 'stdout') stdout += chunk.toString('utf8');
      else stderr += chunk.toString('utf8');
    };
    child.stdout.on('data', (chunk) => collect('stdout', chunk));
    child.stderr.on('data', (chunk) => collect('stderr', chunk));
    child.once('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearTimeout(forceKill);
      reject(new ElectronAriadaError('ARIADA_PROCESS_FAILED', `Unable to start Ariada CLI (${request.command}): ${error.message}`, { cause: error.message }));
    });
    child.once('close', (exitCode, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      clearTimeout(forceKill);
      if (timedOut) {
        reject(new ElectronAriadaError('ARIADA_PROCESS_TIMEOUT', `Ariada CLI exceeded the ${request.timeoutMs} ms process timeout`));
        return;
      }
      if (outputExceeded) {
        reject(new ElectronAriadaError('ARIADA_PROCESS_OUTPUT_LIMIT', `Ariada CLI exceeded the ${request.maxOutputBytes} byte output limit`));
        return;
      }
      if (exitCode === null) {
        reject(new ElectronAriadaError('ARIADA_PROCESS_FAILED', `Ariada CLI ended without an exit code (signal: ${signal ?? 'unknown'})`));
        return;
      }
      resolveResult({ exitCode, signal, stdout, stderr });
    });
  });
}

export function resolveInstalledAriadaInvocation(): AriadaInvocation {
  try {
    const entry = fileURLToPath(import.meta.resolve('@ariada-org/cli'));
    const bin = join(dirname(entry), 'bin.js');
    if (statSync(bin).isFile()) return { command: process.execPath, prefixArgs: [bin] };
  }
  catch {
    // Return the stable actionable error below.
  }
  throw new ElectronAriadaError('ARIADA_CLI_NOT_FOUND', '@ariada-org/cli is not installed; install this package with its production dependencies');
}

export function processRequest(invocation: AriadaInvocation, args: readonly string[], cwd: string, timeoutMs: number): ProcessRequest {
  return {
    command: invocation.command,
    args: [...(invocation.prefixArgs ?? []), ...args],
    cwd,
    timeoutMs,
    maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
  };
}
