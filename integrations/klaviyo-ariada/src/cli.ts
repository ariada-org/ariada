#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { KlaviyoAriadaError } from './errors.js';
import { scanKlaviyo } from './runner.js';
import type { KlaviyoHostedSurface, KlaviyoScanOptions, KlaviyoScanSource } from './types.js';

const HELP = `Usage:
  klaviyo-ariada url <landing-page|signup-form|email-web-view> <public-url> [options]
  klaviyo-ariada export <template.html> [options]

Options:
  --output-dir <path>               Artifact directory (default: klaviyo-ariada-output)
  --browser <name>                  chromium | firefox | webkit (default: chromium)
  --severity-threshold <severity>   minor | moderate | serious | critical
  --timeout-ms <milliseconds>       Positive navigation timeout (default: 30000)
  -h, --help                        Show this help
`;

function valueAfter(argv: readonly string[], index: number, option: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new KlaviyoAriadaError('INVALID_INPUT', `${option} requires a value`);
  }
  return value;
}

function parseBrowser(value: string): NonNullable<KlaviyoScanOptions['browser']> {
  if (value !== 'chromium' && value !== 'firefox' && value !== 'webkit') {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Unsupported browser: ${value}`);
  }
  return value;
}

function parseSeverityThreshold(value: string): NonNullable<KlaviyoScanOptions['severityThreshold']> {
  if (value !== 'minor' && value !== 'moderate' && value !== 'serious' && value !== 'critical') {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Unsupported severity: ${value}`);
  }
  return value;
}

function parseTimeoutMs(value: string): number {
  const timeoutMs = Number(value);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new KlaviyoAriadaError('INVALID_INPUT', '--timeout-ms must be a positive safe integer');
  }
  return timeoutMs;
}

interface OptionValues {
  outputDirectory?: string;
  browser?: KlaviyoScanOptions['browser'];
  severityThreshold?: KlaviyoScanOptions['severityThreshold'];
  timeoutMs?: number;
}

function applyOption(values: OptionValues, argument: string, value: string): void {
  if (argument === '--output-dir') {
    values.outputDirectory = value;
  }
  else if (argument === '--browser') {
    values.browser = parseBrowser(value);
  }
  else if (argument === '--severity-threshold') {
    values.severityThreshold = parseSeverityThreshold(value);
  }
  else if (argument === '--timeout-ms') {
    values.timeoutMs = parseTimeoutMs(value);
  }
  else {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Unknown option: ${argument}`);
  }
}

function buildOptions(values: OptionValues): KlaviyoScanOptions {
  const { outputDirectory, browser, severityThreshold, timeoutMs } = values;
  return {
    ...(outputDirectory === undefined ? {} : { outputDirectory }),
    ...(browser === undefined ? {} : { browser }),
    ...(severityThreshold === undefined ? {} : { severityThreshold }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
}

function collectArguments(argv: readonly string[]): { positional: string[]; options: KlaviyoScanOptions } {
  const positional: string[] = [];
  const values: OptionValues = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) {
      continue;
    }
    if (!argument.startsWith('-')) {
      positional.push(argument);
      continue;
    }
    const value = valueAfter(argv, index, argument);
    index += 1;
    applyOption(values, argument, value);
  }
  return { positional, options: buildOptions(values) };
}

function parseHostedSurface(surface: string | undefined): KlaviyoHostedSurface {
  if (surface !== 'landing-page' && surface !== 'signup-form' && surface !== 'email-web-view') {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Unsupported Klaviyo hosted surface: ${surface}`);
  }
  return surface;
}

function parseSource(positional: readonly string[]): KlaviyoScanSource {
  const command = positional[0];
  if (command === 'url' && positional.length === 3) {
    return { kind: 'hosted-url', surface: parseHostedSurface(positional[1]), url: positional[2] as string };
  }
  if (command === 'export' && positional.length === 2) {
    return { kind: 'exported-html', surface: 'email-template-export', path: positional[1] as string };
  }
  throw new KlaviyoAriadaError('INVALID_INPUT', 'Command does not match a supported usage form');
}

function parseCli(argv: readonly string[]): { help: true; options: KlaviyoScanOptions } | { help: false; source: KlaviyoScanSource; options: KlaviyoScanOptions } {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    return { help: true, options: {} };
  }
  const { positional, options } = collectArguments(argv);
  return {
    help: false,
    source: parseSource(positional),
    options,
  };
}

async function runCli(argv: readonly string[], stdout: Pick<NodeJS.WriteStream, 'write'>, stderr: Pick<NodeJS.WriteStream, 'write'>): Promise<number> {
  try {
    const parsed = parseCli(argv);
    if (parsed.help) {
      stdout.write(HELP);
      return 0;
    }
    const result = await scanKlaviyo(parsed.source, parsed.options);
    stdout.write(`${JSON.stringify({
      source: result.source,
      targetUrl: result.targetUrl,
      artifactPath: result.artifactPath,
      scanId: result.scan.scanId,
      summary: result.scan.summary,
      exitCode: result.scan.exitCode,
    }, null, 2)}\n`);
    return result.scan.exitCode;
  }
  catch (error) {
    if (error instanceof KlaviyoAriadaError) {
      stderr.write(`${error.code}: ${error.message}\n`);
      return error.code === 'INVALID_INPUT' ? 2 : 3;
    }
    stderr.write(`UNEXPECTED_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
    return 3;
  }
}

process.exitCode = await runCli(process.argv.slice(2), process.stdout, process.stderr);
