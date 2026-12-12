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

import { pathToFileURL } from 'node:url';

import { AriadaGateError, ElectronAriadaError } from './errors.js';
import { scanElectronRenderer } from './integration.js';
import type { ElectronScanResult, ScanElectronRendererOptions } from './types.js';

const HELP = `electron-ariada [options]

Renderer target (exactly one, unless supplied by config):
  --renderer-url <url>       Existing Electron renderer dev-server URL
  --renderer-path <path>     Built renderer index.html or output directory

Options:
  --project-root <path>      Electron project root (default: current directory)
  --config <path>            JSON config (default: ariada.electron.json when present)
  --output-dir <path>        Report directory (default: .ariada/electron)
  --mode <gate|report>       Gate throws/exits 1; report returns findings (default: report)
  --browser <name>           chromium, firefox, or webkit (default: chromium)
  --severity-threshold <s>   minor, moderate, serious, or critical
  --timeout-ms <number>      Browser navigation timeout
  --help                     Show this help
`;

type MutableScanOptions = { -readonly [K in keyof ScanElectronRendererOptions]: ScanElectronRendererOptions[K] };

function valueAfterFlag(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new ElectronAriadaError('CONFIG_INVALID', `Missing value for ${flag}`);
  }
  return value;
}

function choiceOption<T extends string>(value: string, allowed: readonly T[], message: string): T {
  if (!allowed.includes(value as T)) {
    throw new ElectronAriadaError('CONFIG_INVALID', message);
  }
  return value as T;
}

function timeoutOption(value: string): number {
  const timeoutMs = Number(value);
  if (!Number.isSafeInteger(timeoutMs)) {
    throw new ElectronAriadaError('CONFIG_INVALID', '--timeout-ms must be an integer');
  }
  return timeoutMs;
}

function applyOption(options: MutableScanOptions, flag: string, value: string): void {
  switch (flag) {
    case '--project-root':
      options.projectRoot = value;
      break;
    case '--config':
      options.configPath = value;
      break;
    case '--renderer-url':
      options.rendererUrl = value;
      break;
    case '--renderer-path':
      options.rendererPath = value;
      break;
    case '--output-dir':
      options.outputDir = value;
      break;
    case '--mode':
      options.mode = choiceOption(value, ['gate', 'report'] as const, '--mode must be gate or report');
      break;
    case '--browser':
      options.browser = choiceOption(
        value,
        ['chromium', 'firefox', 'webkit'] as const,
        '--browser must be chromium, firefox, or webkit',
      );
      break;
    case '--severity-threshold':
      options.severityThreshold = choiceOption(
        value,
        ['minor', 'moderate', 'serious', 'critical'] as const,
        '--severity-threshold must be minor, moderate, serious, or critical',
      );
      break;
    case '--timeout-ms':
      options.timeoutMs = timeoutOption(value);
      break;
    default:
      throw new ElectronAriadaError('CONFIG_INVALID', `Unknown option: ${flag}`);
  }
}

function parseArguments(argv: readonly string[]): { help: boolean; options: ScanElectronRendererOptions } {
  const options: MutableScanOptions = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--help' || flag === '-h') return { help: true, options };
    const value = valueAfterFlag(argv, index, flag);
    index += 1;
    applyOption(options, flag, value);
  }
  return { help: false, options };
}

function resultSummary(status: string, result: ElectronScanResult) {
  return {
    status,
    mode: result.mode,
    cliExitCode: result.cliExitCode,
    findingCount: result.findingCount,
    severityCounts: result.severityCounts,
    targetKind: result.targetKind,
    targetUrl: result.targetUrl,
    reportPath: result.reportPath,
  };
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  try {
    const parsed = parseArguments(argv);
    if (parsed.help) {
      process.stdout.write(HELP);
      return 0;
    }
    const result = await scanElectronRenderer(parsed.options);
    process.stdout.write(`${JSON.stringify(resultSummary(result.passed ? 'passed' : 'reported', result))}\n`);
    return 0;
  }
  catch (error) {
    if (error instanceof AriadaGateError) {
      process.stdout.write(`${JSON.stringify(resultSummary('failed', error.result))}\n`);
      return 1;
    }
    const payload = error instanceof ElectronAriadaError
      ? { status: 'error', code: error.code, message: error.message, details: error.details }
      : { status: 'error', code: 'INTERNAL', message: error instanceof Error ? error.message : String(error) };
    process.stderr.write(`${JSON.stringify(payload)}\n`);
    if (error instanceof ElectronAriadaError) {
      return error.code.startsWith('CONFIG_') || error.code.startsWith('TARGET_') || error.code === 'PATH_OUTSIDE_PROJECT'
        ? 2
        : 3;
    }
    return 3;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
