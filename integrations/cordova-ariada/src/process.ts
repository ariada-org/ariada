// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process.js` and `dist/process.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CordovaAriadaError } from './errors.js';
import type { AriadaInvocation, ProcessRequest, ProcessResult, ProcessRunner } from './types.js';

const OUTPUT_LIMIT_BYTES = 1_048_576;

export const spawnProcess: ProcessRunner = async (request) => new Promise<ProcessResult>((resolveResult, reject) => {
  let settled = false;
  let stdout = '';
  let stderr = '';
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let didTimeout = false;
  const child = spawn(request.command, [...request.args], {
    cwd: request.cwd,
    env: { ...process.env, ...request.env, FORCE_COLOR: '0' },
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const rejectOnce = (error: Error): void => {
    if (settled)
      return;
    settled = true;
    clearTimeout(timeout);
    child.kill('SIGKILL');
    reject(error);
  };
  const append = (channel: 'stdout' | 'stderr', chunk: Buffer): void => {
    if (channel === 'stdout') {
      stdoutBytes += chunk.byteLength;
      if (stdoutBytes > OUTPUT_LIMIT_BYTES) {
        rejectOnce(new CordovaAriadaError('ARIADA_OUTPUT_LIMIT', 'Ariada stdout exceeded 1 MiB'));
        return;
      }
      stdout += chunk.toString('utf8');
    }
    else {
      stderrBytes += chunk.byteLength;
      if (stderrBytes > OUTPUT_LIMIT_BYTES) {
        rejectOnce(new CordovaAriadaError('ARIADA_OUTPUT_LIMIT', 'Ariada stderr exceeded 1 MiB'));
        return;
      }
      stderr += chunk.toString('utf8');
    }
  };
  child.stdout.on('data', (chunk: Buffer) => append('stdout', chunk));
  child.stderr.on('data', (chunk: Buffer) => append('stderr', chunk));
  child.once('error', (error: Error) => {
    rejectOnce(new CordovaAriadaError('ARIADA_PROCESS_FAILED', `Unable to start Ariada CLI (${request.command}): ${error.message}`, { cause: error }));
  });
  child.once('close', (exitCode: number | null, signal: NodeJS.Signals | null) => {
    if (settled)
      return;
    settled = true;
    clearTimeout(timeout);
    if (didTimeout) {
      reject(new CordovaAriadaError('ARIADA_PROCESS_TIMEOUT', `Ariada CLI exceeded the ${request.timeoutMs} ms process timeout`));
      return;
    }
    if (exitCode === null) {
      reject(new CordovaAriadaError('ARIADA_PROCESS_FAILED', `Ariada CLI ended without an exit code (signal: ${signal ?? 'unknown'})`));
      return;
    }
    resolveResult({ exitCode, signal, stdout, stderr });
  });
  const timeout = setTimeout(() => {
    didTimeout = true;
    child.kill('SIGTERM');
    setTimeout(() => child.kill('SIGKILL'), 1_000).unref();
  }, request.timeoutMs);
  timeout.unref();
});

export function resolveInstalledAriadaInvocation(_projectRoot: string): AriadaInvocation {
  try {
    const entry = fileURLToPath(import.meta.resolve('@ariada-org/cli'));
    const bin = join(dirname(entry), 'bin.js');
    if (statSync(bin).isFile())
      return { command: process.execPath, prefixArgs: [bin] };
  }
  catch {
    // The explicit invocation option remains available for controlled overrides.
  }
  throw new CordovaAriadaError('ARIADA_CLI_NOT_FOUND', '@ariada-org/cli is unavailable from the integration dependency graph. Reinstall @ariada-integrations/cordova-ariada and its required peers.');
}

export function processRequest(invocation: AriadaInvocation, args: readonly string[], cwd: string, timeoutMs: number): ProcessRequest {
  return {
    command: invocation.command,
    args: [...(invocation.prefixArgs ?? []), ...args],
    cwd,
    timeoutMs,
  };
}
