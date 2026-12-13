#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner-entry.js` and `dist/scanner-entry.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

import { loadAriadaScanner, loadPrivateTargetCoreScanner } from './scanner.js';

const EXIT_INVALID_ARGS = 2;
const EXIT_RUNTIME_ERROR = 3;

function value(args: string[], flag: string): string {
  const indexes = args.flatMap((arg, index) => (arg === flag ? [index] : []));
  if (indexes.length !== 1) throw new Error(`Expected exactly one ${flag}`);
  const result = args[(indexes[0] ?? -1) + 1];
  if (result === undefined || result.startsWith('--')) throw new Error(`Missing value for ${flag}`);
  return result;
}

function isGeneratedExportTarget(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      url.port !== '' &&
      url.username === '' &&
      url.password === '' &&
      url.pathname === '/campaign.html' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
}

function parseArgs(args: string[]) {
  const url = args[0];
  if (url === undefined || url.startsWith('--')) throw new Error('Missing scanner URL');
  const allowed = new Set([
    '--output-dir',
    '--browser',
    '--severity-threshold',
    '--timeout-ms',
    '--allow-loopback',
  ]);
  for (let index = 1; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined || !arg.startsWith('--') || !allowed.has(arg)) {
      throw new Error(`Unknown scanner argument: ${String(arg)}`);
    }
    if (arg !== '--allow-loopback') index += 1;
  }
  const browser = value(args, '--browser') as 'chromium' | 'firefox' | 'webkit';
  if (browser !== 'chromium' && browser !== 'firefox' && browser !== 'webkit') {
    throw new Error(`Unknown browser: ${browser}`);
  }
  const severityThreshold = value(args, '--severity-threshold') as 'minor' | 'moderate' | 'serious' | 'critical';
  if (
    severityThreshold !== 'critical' &&
    severityThreshold !== 'serious' &&
    severityThreshold !== 'moderate' &&
    severityThreshold !== 'minor'
  ) {
    throw new Error(`Unknown severity threshold: ${severityThreshold}`);
  }
  const timeoutMs = Number(value(args, '--timeout-ms'));
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid --timeout-ms');
  const allowLoopbackCount = args.filter((arg) => arg === '--allow-loopback').length;
  if (allowLoopbackCount > 1) throw new Error('Duplicate --allow-loopback');
  const allowLoopback = allowLoopbackCount === 1;
  if (allowLoopback && !isGeneratedExportTarget(url)) {
    throw new Error('--allow-loopback is restricted to the generated export target');
  }
  return {
    url,
    outputDir: value(args, '--output-dir'),
    browser,
    severityThreshold,
    timeoutMs,
    allowLoopback,
  };
}

async function main(): Promise<void> {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`mailerlite-ariada scanner entry: ${(error as Error).message}\n`);
    process.exitCode = EXIT_INVALID_ARGS;
    return;
  }
  const scanner = await loadAriadaScanner();
  const coreScan = options.allowLoopback ? await loadPrivateTargetCoreScanner() : undefined;
  process.exitCode = await scanner.runScan(
    options.url,
    {
      outputDir: options.outputDir,
      browser: options.browser,
      format: 'json',
      severityThreshold: options.severityThreshold,
      timeoutMs: options.timeoutMs,
    },
    process.stdout,
    process.stderr,
    coreScan,
  );
}

void main().catch((error) => {
  process.stderr.write(
    `mailerlite-ariada scanner entry: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = EXIT_RUNTIME_ERROR;
});
