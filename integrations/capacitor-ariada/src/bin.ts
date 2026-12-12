#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/bin.js` and `dist/bin.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { AriadaInvocationError, CapacitorAriadaError } from './errors.js';
import { scanCapacitor } from './scan.js';

interface CliOptions {
  projectRoot?: string;
  configPath?: string;
  webDir?: string;
  url?: string;
  target?: 'auto' | 'webDir' | 'serverUrl';
  outputDir?: string;
  browser?: 'chromium' | 'firefox' | 'webkit';
  severityThreshold?: 'minor' | 'moderate' | 'serious' | 'critical';
  timeoutMs?: number;
  processTimeoutMs?: number;
}

const VERSION = '0.1.0';
const HELP = `Usage: capacitor-ariada scan [options]

Options:
  --project-root <path>           Capacitor project root (default: cwd)
  --config <path>                 Explicit capacitor.config.json or .ts
  --web-dir <path>                Explicit compiled web directory
  --url <http(s)-url>             Explicit already-served target
  --target <mode>                 auto | webDir | serverUrl (default: auto)
  --output-dir <path>             Keep scan.json under this project-relative path
  --browser <name>                chromium | firefox | webkit
  --severity-threshold <level>    minor | moderate | serious | critical
  --timeout-ms <ms>               Ariada navigation timeout
  --process-timeout-ms <ms>       Hard subprocess timeout
  --help                          Show help
  --version                       Show version
`;

function valueAfter(args: readonly string[], index: number): string {
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new CapacitorAriadaError('TARGET_INVALID', `Missing value for ${args[index] ?? 'option'}`);
  }
  return value;
}

function positiveInteger(value: string, option: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new CapacitorAriadaError('TARGET_INVALID', `${option} must be a positive integer`);
  }
  return parsed;
}

type CliTarget = Exclude<CliOptions['target'], undefined>;
type CliBrowser = Exclude<CliOptions['browser'], undefined>;
type CliSeverity = Exclude<CliOptions['severityThreshold'], undefined>;

const TARGETS: readonly CliTarget[] = ['auto', 'webDir', 'serverUrl'];
const BROWSERS: readonly CliBrowser[] = ['chromium', 'firefox', 'webkit'];
const SEVERITIES: readonly CliSeverity[] = ['minor', 'moderate', 'serious', 'critical'];

function choice<T extends string>(value: string, allowed: readonly T[], option: string): T {
  if (!allowed.includes(value as T)) {
    throw new CapacitorAriadaError('TARGET_INVALID', `Invalid ${option} value: ${value}`);
  }
  return value as T;
}

function applyOption(options: CliOptions, option: string | undefined, value: string): void {
  switch (option) {
    case '--project-root':
      options.projectRoot = value;
      break;
    case '--config':
      options.configPath = value;
      break;
    case '--web-dir':
      options.webDir = value;
      break;
    case '--url':
      options.url = value;
      break;
    case '--target':
      options.target = choice(value, TARGETS, '--target');
      break;
    case '--output-dir':
      options.outputDir = value;
      break;
    case '--browser':
      options.browser = choice(value, BROWSERS, '--browser');
      break;
    case '--severity-threshold':
      options.severityThreshold = choice(value, SEVERITIES, '--severity-threshold');
      break;
    case '--timeout-ms':
      options.timeoutMs = positiveInteger(value, option);
      break;
    case '--process-timeout-ms':
      options.processTimeoutMs = positiveInteger(value, option);
      break;
    default:
      throw new CapacitorAriadaError('TARGET_INVALID', `Unknown option: ${String(option)}`);
  }
}

function parseArguments(args: readonly string[]): 'help' | 'version' | CliOptions {
  if (args.includes('--help'))
    return 'help';
  if (args.includes('--version'))
    return 'version';
  if (args[0] !== 'scan') {
    throw new CapacitorAriadaError('TARGET_INVALID', 'The required command is scan');
  }
  const options: CliOptions = {};
  for (let index = 1; index < args.length; index += 1) {
    const option = args[index];
    const value = valueAfter(args, index);
    index += 1;
    applyOption(options, option, value);
  }
  return options;
}

async function main(): Promise<void> {
  const parsed = parseArguments(process.argv.slice(2));
  if (parsed === 'help') {
    process.stdout.write(HELP);
    return;
  }
  if (parsed === 'version') {
    process.stdout.write(`${VERSION}\n`);
    return;
  }
  const result = await scanCapacitor(parsed);
  process.stdout.write(`${JSON.stringify({
    scannedUrl: result.scannedUrl,
    target: result.target.kind,
    exitCode: result.exitCode,
    findings: result.findingsCount,
    artifactPath: result.artifactPath ?? null,
  })}\n`);
  process.exitCode = result.exitCode;
}

void main().catch((error) => {
  const body = error instanceof CapacitorAriadaError
    ? {
      level: 'error',
      code: error.code,
      message: error.message,
      details: error.details,
      ...(error instanceof AriadaInvocationError ? { stderr: error.stderr } : {}),
    }
    : { level: 'error', code: 'UNEXPECTED', message: String(error) };
  process.stderr.write(`${JSON.stringify(body)}\n`);
  process.exitCode = 3;
});
