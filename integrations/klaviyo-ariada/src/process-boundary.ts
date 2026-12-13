// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process-boundary.js` and `dist/process-boundary.d.ts`.
// The source this was built from was never committed; the compiled output is
// `tsc` with the types stripped, so the shapes come back from the declaration
// file and the bodies are the compiled ones.

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KlaviyoAriadaError } from './errors.js';
import type { AriadaSeverity, ScannerRuntimeOptions } from './types.js';

export interface InvokeScannerOptions {
  readonly browser: 'chromium' | 'firefox' | 'webkit';
  readonly severityThreshold: AriadaSeverity;
  readonly timeoutMs: number;
  readonly runtime?: ScannerRuntimeOptions;
}

export interface RawProcessResult {
  readonly command: string;
  readonly argv: readonly string[];
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const MAX_CAPTURE_BYTES = 1024 * 1024;

function childEnvironment(overrides: Readonly<Record<string, string | undefined>> | undefined): Record<string, string | undefined> {
  const environment: Record<string, string | undefined> = { ...process.env };
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === undefined) {
      delete environment[key];
    }
    else {
      environment[key] = value;
    }
  }
  return environment;
}

export async function invokeAriadaScanner(targetUrl: string, outputDirectory: string, options: InvokeScannerOptions): Promise<RawProcessResult> {
  const entrypoint = options.runtime?.entrypoint ?? fileURLToPath(new URL('./scanner-child.js', import.meta.url));
  const argv = [
    entrypoint,
    'scan',
    targetUrl,
    '--output-dir',
    outputDirectory,
    '--format',
    'json',
    '--browser',
    options.browser,
    '--severity-threshold',
    options.severityThreshold,
    '--timeout-ms',
    String(options.timeoutMs),
  ];
  return await new Promise<RawProcessResult>((resolveProcess, rejectProcess) => {
    const child = spawn(process.execPath, argv, {
      env: childEnvironment(options.runtime?.environment),
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: Math.min(options.timeoutMs + 15_000, 2_147_483_647),
    });
    let stdout = '';
    let stderr = '';
    let captureError: KlaviyoAriadaError | undefined;
    const append = (channel: string, chunk: Buffer) => {
      const next = (channel === 'stdout' ? stdout : stderr) + chunk.toString('utf8');
      if (Buffer.byteLength(next, 'utf8') > MAX_CAPTURE_BYTES) {
        captureError = new KlaviyoAriadaError('SCANNER_PROCESS_FAILED', `Ariada ${channel} exceeded ${MAX_CAPTURE_BYTES} bytes`);
        child.kill();
        return;
      }
      if (channel === 'stdout') {
        stdout = next;
      }
      else {
        stderr = next;
      }
    };
    child.stdout.on('data', (chunk) => append('stdout', chunk));
    child.stderr.on('data', (chunk) => append('stderr', chunk));
    child.once('error', (error) => {
      rejectProcess(new KlaviyoAriadaError('SCANNER_PROCESS_FAILED', 'Could not start Ariada scanner process', {
        cause: error.message,
        command: process.execPath,
        argv,
      }));
    });
    child.once('close', (code, signal) => {
      if (captureError) {
        rejectProcess(captureError);
        return;
      }
      if (code === null) {
        rejectProcess(new KlaviyoAriadaError('SCANNER_PROCESS_FAILED', 'Ariada scanner process was terminated', {
          signal,
          stdout,
          stderr,
        }));
        return;
      }
      resolveProcess({ command: process.execPath, argv, exitCode: code, stdout, stderr });
    });
  });
}
