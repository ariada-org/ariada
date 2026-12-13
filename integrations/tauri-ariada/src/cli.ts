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

import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { runTauriAudit, type TauriAuditOptions, type TauriAuditResult } from './ariada.js';
import {
  BROWSERS,
  FRONTEND_SOURCES,
  SEVERITIES,
  loadIntegrationConfig,
  type IntegrationConfig,
  type LoadedIntegrationConfig,
} from './config.js';

interface CliIo {
  readonly stdout?: NodeJS.WritableStream;
  readonly stderr?: NodeJS.WritableStream;
}

interface ParsedArguments {
  readonly command: 'report' | 'gate';
  readonly help: boolean;
  readonly json: boolean;
  readonly values: Partial<Record<string, string>>;
}

class CliUsageError extends Error {
  override readonly name = 'CliUsageError';
}

const VALUE_FLAGS = new Set([
  '--config',
  '--tauri-config',
  '--source',
  '--project-root',
  '--dev-url',
  '--frontend-dist',
  '--output-dir',
  '--ariada-cli',
  '--ariada-config',
  '--severity-threshold',
  '--browser',
  '--timeout-ms',
  '--domains',
]);

export async function main(argv: readonly string[], io: CliIo = {}): Promise<number> {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  try {
    return await runCommand(argv, stdout);
  } catch (error) {
    return reportCliError(stderr, error);
  }
}

async function runCommand(
  argv: readonly string[],
  stdout: NodeJS.WritableStream,
): Promise<number> {
  const parsed = parseArguments(argv);
  if (parsed.help) {
    stdout.write(helpText());
    return 0;
  }
  const cwd = resolve(process.cwd());
  const loaded = await loadCliConfig(cwd, parsed.values['--config']);
  const config: IntegrationConfig = loaded?.config ?? {};
  const configBase = loaded?.directory ?? cwd;
  const options = buildAuditOptions(parsed.values, config, cwd, configBase);
  const result = await runTauriAudit(options);
  writeAuditResult(stdout, parsed, result);
  return exitCodeFor(parsed, result);
}

async function loadCliConfig(
  cwd: string,
  configPath: string | undefined,
): Promise<LoadedIntegrationConfig | undefined> {
  return configPath === undefined
    ? undefined
    : await loadIntegrationConfig(resolve(cwd, configPath));
}

function writeAuditResult(
  stdout: NodeJS.WritableStream,
  parsed: ParsedArguments,
  result: TauriAuditResult,
): void {
  const output = buildAuditOutput(parsed, result);
  if (parsed.json) {
    stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } else {
    stdout.write(formatHumanResult(parsed, result));
  }
}

function buildAuditOutput(parsed: ParsedArguments, result: TauriAuditResult): {
  command: ParsedArguments['command'];
  target: string;
  scannedUrl: string;
  reportPath: string;
  cliExitCode: number;
  summary: TauriAuditResult['summary'];
} {
  return {
    command: parsed.command,
    target: result.target.source,
    scannedUrl: result.scannedUrl,
    reportPath: result.reportPath,
    cliExitCode: result.process.exitCode,
    summary: result.summary,
  };
}

function formatHumanResult(parsed: ParsedArguments, result: TauriAuditResult): string {
  return [
    `Ariada Tauri ${parsed.command}`,
    `Target: ${result.target.source} (${result.scannedUrl})`,
    `Canonical report: ${result.reportPath}`,
    `Findings: ${result.summary.totalFindings} (critical ${result.summary.severityCounts.critical}, serious ${result.summary.severityCounts.serious}, moderate ${result.summary.severityCounts.moderate}, minor ${result.summary.severityCounts.minor})`,
    `Gate ${result.summary.threshold}: ${result.summary.passed ? 'PASS' : `FAIL (${result.summary.blockingFindings} blocking)`}`,
    '',
  ].join('\n');
}

function exitCodeFor(parsed: ParsedArguments, result: TauriAuditResult): number {
  return parsed.command === 'gate' && !result.summary.passed ? 1 : 0;
}

function reportCliError(stderr: NodeJS.WritableStream, error: unknown): number {
  const usage = error instanceof CliUsageError;
  stderr.write(`ariada-tauri: ${usage ? 'usage' : 'error'}: ${errorMessage(error)}\n`);
  if (usage) stderr.write('Run ariada-tauri --help for usage.\n');
  if (!usage && process.env['ARIADA_TAURI_DEBUG'] === '1' && error instanceof Error && error.stack !== undefined) {
    stderr.write(`${error.stack}\n`);
  }
  return usage ? 2 : 3;
}

function buildAuditOptions(
  values: Partial<Record<string, string>>,
  config: IntegrationConfig,
  cwd: string,
  configBase: string,
): TauriAuditOptions {
  const tauriConfigPath = selectPath(
    values['--tauri-config'],
    config.tauriConfig,
    'src-tauri/tauri.conf.json',
    cwd,
    configBase,
  );
  const projectRoot = selectOptionalPath(
    values['--project-root'],
    config.projectRoot,
    cwd,
    configBase,
  );
  const outputDir = selectPath(
    values['--output-dir'],
    config.outputDir,
    'ariada-output/tauri',
    cwd,
    configBase,
  );
  const cliEntrypoint = selectOptionalPath(
    values['--ariada-cli'],
    config.ariadaCli,
    cwd,
    configBase,
  );
  const ariadaConfigPath = selectOptionalPath(
    values['--ariada-config'],
    config.ariadaConfig,
    cwd,
    configBase,
  );
  const source = enumValue(values['--source'] ?? config.source ?? 'auto', '--source', FRONTEND_SOURCES);
  const browser = enumValue(values['--browser'] ?? config.browser ?? 'chromium', '--browser', BROWSERS);
  const severityThreshold = enumValue(
    values['--severity-threshold'] ?? config.severityThreshold ?? 'moderate',
    '--severity-threshold',
    SEVERITIES,
  );
  const timeoutMs = parseTimeout(values['--timeout-ms'], config.timeoutMs);
  const domains = parseDomains(values['--domains'], config.domains);
  return {
    tauriConfigPath,
    source: source,
    outputDir,
    severityThreshold: severityThreshold,
    browser: browser,
    timeoutMs,
    ...(projectRoot === undefined ? {} : { projectRoot }),
    ...(values['--dev-url'] ?? config.devUrl) === undefined
      ? {}
      : { devUrl: values['--dev-url'] ?? config.devUrl },
    ...(values['--frontend-dist'] ?? config.frontendDist) === undefined
      ? {}
      : { frontendDist: values['--frontend-dist'] ?? config.frontendDist },
    ...(cliEntrypoint === undefined ? {} : { cliEntrypoint }),
    ...(ariadaConfigPath === undefined ? {} : { ariadaConfigPath }),
    ...(domains === undefined ? {} : { domains }),
  };
}

interface ArgumentParseState {
  help: boolean;
  json: boolean;
  values: Partial<Record<string, string>>;
}

function parseArguments(argv: readonly string[]): ParsedArguments {
  const early = helpResultFor(argv);
  if (early !== undefined) return early;
  const command = requireCommand(argv[0]);
  const state: ArgumentParseState = { help: false, json: false, values: {} };
  for (let index = 1; index < argv.length; index += 1) {
    index += consumeArgument(argv, index, state);
  }
  return { command, help: state.help, json: state.json, values: state.values };
}

function helpResultFor(argv: readonly string[]): ParsedArguments | undefined {
  if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
    return { command: 'report', help: true, json: false, values: {} };
  }
  return undefined;
}

function requireCommand(command: string | undefined): 'report' | 'gate' {
  if (command !== 'report' && command !== 'gate') {
    throw new CliUsageError(`Expected command report or gate, got ${JSON.stringify(command)}`);
  }
  return command;
}

function consumeArgument(
  argv: readonly string[],
  index: number,
  state: ArgumentParseState,
): number {
  const token = argv[index] ?? '';
  if (token === '--help' || token === '-h') {
    state.help = true;
    return 0;
  }
  if (token === '--json') {
    state.json = true;
    return 0;
  }
  const { flag, equals } = splitFlagToken(token);
  if (!VALUE_FLAGS.has(flag)) throw new CliUsageError(`Unknown option ${JSON.stringify(flag)}`);
  state.values[flag] = readFlagValue(argv, index, token, flag, equals, state.values);
  return equals === -1 ? 1 : 0;
}

function splitFlagToken(token: string): { flag: string; equals: number } {
  const equals = token.indexOf('=');
  return { flag: equals === -1 ? token : token.slice(0, equals), equals };
}

function readFlagValue(
  argv: readonly string[],
  index: number,
  token: string,
  flag: string,
  equals: number,
  values: Partial<Record<string, string>>,
): string {
  if (values[flag] !== undefined)
    throw new CliUsageError(`Option ${flag} was provided more than once`);
  const value = equals === -1 ? argv[index + 1] : token.slice(equals + 1);
  if (value === undefined || value === '' || (equals === -1 && value.startsWith('--'))) {
    throw new CliUsageError(`Option ${flag} requires a value`);
  }
  return value;
}

function selectPath(
  cliValue: string | undefined,
  configValue: string | undefined,
  fallback: string,
  cwd: string,
  configBase: string,
): string {
  if (cliValue !== undefined) return resolve(cwd, cliValue);
  return resolve(configBase, configValue ?? fallback);
}

function selectOptionalPath(
  cliValue: string | undefined,
  configValue: string | undefined,
  cwd: string,
  configBase: string,
): string | undefined {
  if (cliValue !== undefined) return resolve(cwd, cliValue);
  return configValue === undefined ? undefined : resolve(configBase, configValue);
}

function enumValue<T extends string>(value: string, flag: string, allowed: readonly T[]): T {
  if (!allowed.includes(value as T))
    throw new CliUsageError(`${flag} must be one of: ${allowed.join(', ')}`);
  return value as T;
}

function parseTimeout(cliValue: string | undefined, configValue: number | undefined): number {
  if (cliValue === undefined) return configValue ?? 30_000;
  const value = Number(cliValue);
  if (!Number.isInteger(value) || value <= 0 || value > 600_000) {
    throw new CliUsageError('--timeout-ms must be an integer from 1 through 600000');
  }
  return value;
}

function parseDomains(
  cliValue: string | undefined,
  configValue: readonly string[] | undefined,
): readonly string[] | undefined {
  if (cliValue === undefined) return configValue;
  const domains = cliValue
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (domains.length === 0 || new Set(domains).size !== domains.length) {
    throw new CliUsageError('--domains must be a comma-separated list without duplicates');
  }
  return domains;
}

function helpText(): string {
  return (
    `Usage: ariada-tauri <report|gate> [options]\n\n` +
    `Commands:\n` +
    `  report  Scan and report findings; exit 0 after a valid scan.\n` +
    `  gate    Scan and exit 1 when findings meet the severity threshold.\n\n` +
    `Options:\n` +
    `  --config <path>              Ariada Tauri wrapper JSON.\n` +
    `  --tauri-config <path>        tauri.conf.json (default src-tauri/tauri.conf.json).\n` +
    `  --source <auto|dev|dist>     auto prefers devUrl when present.\n` +
    `  --project-root <path>        Containment root for config and frontendDist.\n` +
    `  --dev-url <url>              Explicit loopback HTTP(S) frontend URL.\n` +
    `  --frontend-dist <path>       Explicit local output, relative to Tauri config.\n` +
    `  --output-dir <path>          Canonical Ariada report directory.\n` +
    `  --ariada-cli <path>          Explicit @ariada-org/cli dist/bin.js.\n` +
    `  --ariada-config <path>       Optional config passed to Ariada CLI.\n` +
    `  --severity-threshold <level> minor | moderate | serious | critical.\n` +
    `  --browser <name>             chromium | firefox | webkit.\n` +
    `  --timeout-ms <number>        Navigation timeout, maximum 600000.\n` +
    `  --domains <list>             Comma-separated Ariada domains.\n` +
    `  --json                       Print wrapper summary as JSON.\n` +
    `  -h, --help                   Show this help.\n`
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const invokedPath = process.argv[1] === undefined ? undefined : resolve(process.argv[1]);
if (invokedPath !== undefined && invokedPath === fileURLToPath(import.meta.url)) {
  void main(process.argv.slice(2)).then((exitCode) => {
    process.exitCode = exitCode;
  });
}
