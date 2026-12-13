#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

import { AriadaGateError, CordovaAriadaError } from './errors.js';
import { scanCordovaBundle } from './integration.js';
import { BROWSERS, MODES, SEVERITIES, type AriadaInvocation, type CordovaScanResult, type ScanCordovaOptions } from './types.js';

interface ParsedTask {
  help: boolean;
  options: ScanCordovaOptions;
  invocation?: AriadaInvocation;
}

const HELP = `Usage: cordova-ariada [options]

Options:
  --project-root <path>       Cordova project root (default: current directory)
  --config <path>             Integration config relative to project root
  --www-dir <path>            Override configured www output
  --entry <path>              Override config.xml content entry
  --report-dir <path>         Override report directory
  --mode <gate|report>        Fail or only report findings
  --severity <level>          minor | moderate | serious | critical
  --browser <name>            chromium | firefox | webkit
  --timeout-ms <number>       Ariada navigation timeout
  --domains <ids>             Comma-separated Ariada domain ids
  --ariada-bin <path>         Explicit @ariada-org/cli dist/bin.js
  --help                      Show this help
`;

function nextValue(argv: readonly string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--'))
    throw new Error(`${flag} requires a value`);
  return value;
}

function enumValue<T extends string>(value: string, allowed: readonly T[], flag: string): T {
  if (!allowed.includes(value as T))
    throw new Error(`${flag} must be one of ${allowed.join(', ')}`);
  return value as T;
}

function collectArgValues(argv: readonly string[]): { help: boolean; values: Record<string, string> } {
  const values: Record<string, string> = {};
  let help = false;
  const valueFlags = new Set([
    '--project-root',
    '--config',
    '--www-dir',
    '--entry',
    '--report-dir',
    '--mode',
    '--severity',
    '--browser',
    '--timeout-ms',
    '--domains',
    '--ariada-bin',
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--help') {
      help = true;
      continue;
    }
    if (flag === undefined || !valueFlags.has(flag))
      throw new Error(`Unknown option: ${flag ?? ''}`);
    if (values[flag] !== undefined)
      throw new Error(`Duplicate option: ${flag}`);
    values[flag] = nextValue(argv, index, flag);
    index += 1;
  }
  return { help, values };
}

function timeoutMsValue(values: Record<string, string>): number | undefined {
  const raw = values['--timeout-ms'];
  if (raw === undefined) return undefined;
  const timeout = Number(raw);
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 300_000) {
    throw new Error('--timeout-ms must be an integer from 1000 through 300000');
  }
  return timeout;
}

function domainIdsValue(values: Record<string, string>): readonly string[] | undefined {
  const raw = values['--domains'];
  if (raw === undefined) return undefined;
  const domains = raw.split(',').map((domain) => domain.trim()).filter(Boolean);
  if (domains.length === 0)
    throw new Error('--domains requires at least one domain id');
  return domains;
}

function invocationFor(values: Record<string, string>, cwd: string): AriadaInvocation | undefined {
  const bin = values['--ariada-bin'];
  return bin ? { command: process.execPath, prefixArgs: [resolve(cwd, bin)] } : undefined;
}

// The order below is observable behaviour, pinned by the behavioural
// tests named for this module in the release registry: the argv loop throws first,
// then mode, severity, browser, timeout and domains are validated in that
// sequence, whatever order the flags appeared in.
export function parseTaskArgs(argv: readonly string[], cwd = process.cwd()): ParsedTask {
  const { help, values } = collectArgValues(argv);
  let projectRoot = resolve(cwd);
  if (values['--project-root'] !== undefined)
    projectRoot = resolve(cwd, values['--project-root']);
  const options: ScanCordovaOptions = { projectRoot };
  if (values['--config'] !== undefined)
    options.configPath = values['--config'];
  if (values['--www-dir'] !== undefined)
    options.wwwDir = values['--www-dir'];
  if (values['--entry'] !== undefined)
    options.entry = values['--entry'];
  if (values['--report-dir'] !== undefined)
    options.reportDir = values['--report-dir'];
  if (values['--mode'] !== undefined) {
    options.mode = enumValue(values['--mode'] as string, MODES, '--mode');
  }
  if (values['--severity'] !== undefined) {
    options.severityThreshold = enumValue(values['--severity'] as string, SEVERITIES, '--severity');
  }
  if (values['--browser'] !== undefined) {
    options.browser = enumValue(values['--browser'] as string, BROWSERS, '--browser');
  }
  const timeoutMs = timeoutMsValue(values);
  if (timeoutMs !== undefined)
    options.timeoutMs = timeoutMs;
  const domains = domainIdsValue(values);
  if (domains !== undefined)
    options.domains = domains;
  const invocation = invocationFor(values, cwd);
  return { help, options, ...(invocation ? { invocation } : {}) };
}

function resultSummary(result: CordovaScanResult): string {
  return `${JSON.stringify({
    passed: result.passed,
    mode: result.mode,
    findingCount: result.findingCount,
    severityCounts: result.severityCounts,
    reportPath: result.reportPath,
  })}\n`;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  try {
    const parsed = parseTaskArgs(argv);
    if (parsed.help) {
      process.stdout.write(HELP);
      return 0;
    }
    const result = await scanCordovaBundle({ ...parsed.options, invocation: parsed.invocation } as ScanCordovaOptions);
    process.stdout.write(resultSummary(result));
    return 0;
  }
  catch (error) {
    if (error instanceof AriadaGateError) {
      process.stderr.write(resultSummary(error.result));
      return 1;
    }
    const payload = error instanceof CordovaAriadaError
      ? { code: error.code, message: error.message }
      : { code: 'INVALID_ARGUMENT', message: error instanceof Error ? error.message : String(error) };
    process.stderr.write(`${JSON.stringify(payload)}\n`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
