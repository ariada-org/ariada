// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner-boundary.js` and `dist/scanner-boundary.d.ts`.
// The source this was built from was never committed; the compiled output is
// `tsc` with the types stripped, so the shapes come back from the declaration
// file and the bodies are the compiled ones.

import { PassThrough } from 'node:stream';

import { runScan as ariadaRunScan } from '@ariada-org/cli';

import { CampaignMonitorAriadaError } from './errors.js';

export type AriadaRunScan = typeof ariadaRunScan;
export type AriadaCoreScan = NonNullable<Parameters<AriadaRunScan>[4]>;

export interface AriadaRuntime {
  readonly runScan?: AriadaRunScan;
  readonly coreScan?: AriadaCoreScan;
}

export interface ScannerInvocation {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const MAX_CAPTURE_BYTES = 64 * 1024;

function captureOutput(): { stream: PassThrough; text: () => string } {
  const stream = new PassThrough();
  const chunks: Buffer[] = [];
  let bytes = 0;
  stream.on('data', (chunk: Buffer) => {
    const copy = Buffer.from(chunk);
    bytes += copy.length;
    if (bytes <= MAX_CAPTURE_BYTES) {
      chunks.push(copy);
    }
  });
  return {
    stream,
    text: () => {
      if (bytes > MAX_CAPTURE_BYTES) {
        throw new CampaignMonitorAriadaError('SCANNER_FAILED', 'Ariada diagnostic output exceeded ' + MAX_CAPTURE_BYTES + ' bytes', { bytes });
      }
      return Buffer.concat(chunks).toString('utf8');
    },
  };
}

const loopbackCoreScan: AriadaCoreScan = async (url, options) => {
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    throw new Error('Private-network scanning is permitted only for the recipe loopback export');
  }
  const rawTimeout = options['timeoutMs'];
  const timeoutMs = typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) ? rawTimeout : 30_000;
  const rawPlaywright = options['playwright'];
  const playwrightRecord: Record<string, unknown> = typeof rawPlaywright === 'object' && rawPlaywright !== null
    ? rawPlaywright as Record<string, unknown>
    : {};
  const rawBrowser = playwrightRecord['browser'];
  const browser = rawBrowser === 'firefox' || rawBrowser === 'webkit' ? rawBrowser : 'chromium';
  const core = await import('@ariada-org/core-playwright');
  const result = await core.scan(url, {
    allowPrivate: true,
    timeoutMs,
    playwright: { browser, headless: true },
  });
  return { report: result.report };
};

export async function invokeAriadaScanner(targetUrl: string, outputDirectory: string, options: {
  readonly browser: 'chromium' | 'firefox' | 'webkit';
  readonly severityThreshold: 'critical' | 'serious' | 'moderate' | 'minor';
  readonly timeoutMs: number;
  readonly allowLoopback: boolean;
}, runtime: AriadaRuntime = {}): Promise<ScannerInvocation> {
  const stdout = captureOutput();
  const stderr = captureOutput();
  const runScan = runtime.runScan ?? ariadaRunScan;
  const coreScan = options.allowLoopback ? (runtime.coreScan ?? loopbackCoreScan) : undefined;
  let exitCode;
  try {
    exitCode = await runScan(targetUrl, {
      browser: options.browser,
      format: 'json',
      outputDir: outputDirectory,
      severityThreshold: options.severityThreshold,
      timeoutMs: options.timeoutMs,
    }, stdout.stream, stderr.stream, coreScan);
  }
  catch (error) {
    throw new CampaignMonitorAriadaError('SCANNER_FAILED', 'The @ariada-org/cli root runScan export threw before producing a result', { cause: error instanceof Error ? error.message : String(error) });
  }
  return {
    exitCode,
    stdout: stdout.text(),
    stderr: stderr.text(),
  };
}
