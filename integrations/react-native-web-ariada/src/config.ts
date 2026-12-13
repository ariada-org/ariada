// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import type {
  BrowserName,
  GateMode,
  ReactNativeWebScanOptions,
  ResolvedScanOptions,
  Severity,
} from './types.js';

const MODES: readonly GateMode[] = ['gate', 'report'];
const BROWSERS: readonly BrowserName[] = ['chromium', 'firefox', 'webkit'];
const SEVERITIES: readonly Severity[] = ['critical', 'serious', 'moderate', 'minor'];
const CONFIG_KEYS = new Set([
  'mode',
  'url',
  'buildOutput',
  'outputDir',
  'browser',
  'severityThreshold',
  'timeoutMs',
]);

export class ConfigurationError extends Error {
  readonly exitCode = 2;

  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown, key: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length === 0) {
    throw new ConfigurationError(`${key} must be a non-empty string`);
  }
  return value;
}

function optionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  key: string,
): T | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new ConfigurationError(`${key} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function optionalTimeout(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 600_000) {
    throw new ConfigurationError('timeoutMs must be an integer from 1 to 600000');
  }
  return value as number;
}

export function parseConfigObject(value: unknown): ReactNativeWebScanOptions {
  if (!isRecord(value)) throw new ConfigurationError('config must be a JSON object');
  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.has(key)) {
      throw new ConfigurationError(`unknown config key: ${key}`);
    }
  }
  return {
    mode: optionalEnum(value['mode'], MODES, 'mode'),
    url: optionalString(value['url'], 'url'),
    buildOutput: optionalString(value['buildOutput'], 'buildOutput'),
    outputDir: optionalString(value['outputDir'], 'outputDir'),
    browser: optionalEnum(value['browser'], BROWSERS, 'browser'),
    severityThreshold: optionalEnum(value['severityThreshold'], SEVERITIES, 'severityThreshold'),
    timeoutMs: optionalTimeout(value['timeoutMs']),
  };
}

function parseTimeoutArgument(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) {
    throw new ConfigurationError('--timeout-ms must be a positive integer');
  }
  return optionalTimeout(Number(value));
}

export interface ParsedCommandLine {
  help: boolean;
  version: boolean;
  configPath?: string;
  overrides: ReactNativeWebScanOptions;
}

export function parseCommandLine(args: readonly string[]): ParsedCommandLine {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...args],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: 'boolean', short: 'h', default: false },
        version: { type: 'boolean', short: 'v', default: false },
        config: { type: 'string' },
        url: { type: 'string' },
        'build-output': { type: 'string' },
        'output-dir': { type: 'string' },
        mode: { type: 'string' },
        browser: { type: 'string' },
        'severity-threshold': { type: 'string' },
        'timeout-ms': { type: 'string' },
      },
    });
  } catch (error) {
    throw new ConfigurationError(error instanceof Error ? error.message : String(error));
  }
  if (
    parsed.positionals.length > 1 ||
    (parsed.positionals.length === 1 && parsed.positionals[0] !== 'scan')
  ) {
    throw new ConfigurationError('the only supported positional command is scan');
  }
  const values = parsed.values;
  const overrides: ReactNativeWebScanOptions = {
    mode: optionalEnum(values['mode'], MODES, '--mode'),
    url: optionalString(values['url'], '--url'),
    buildOutput: optionalString(values['build-output'], '--build-output'),
    outputDir: optionalString(values['output-dir'], '--output-dir'),
    browser: optionalEnum(values['browser'], BROWSERS, '--browser'),
    severityThreshold: optionalEnum(values['severity-threshold'], SEVERITIES, '--severity-threshold'),
    timeoutMs: parseTimeoutArgument(values['timeout-ms']),
  };
  return {
    help: values['help'] === true,
    version: values['version'] === true,
    configPath: optionalString(values['config'], '--config'),
    overrides,
  };
}

export async function readConfigFile(
  path: string,
  cwd = process.cwd(),
): Promise<ReactNativeWebScanOptions> {
  const absolutePath = resolve(cwd, path);
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(absolutePath, 'utf8'));
  } catch (error) {
    throw new ConfigurationError(
      `cannot read config ${absolutePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return parseConfigObject(parsed);
}

export function mergeOptions(
  base: ReactNativeWebScanOptions,
  overrides: ReactNativeWebScanOptions,
): ReactNativeWebScanOptions {
  const merged: ReactNativeWebScanOptions = { ...base, ...overrides };
  if (overrides.url !== undefined) delete merged.buildOutput;
  if (overrides.buildOutput !== undefined) delete merged.url;
  return merged;
}

export function resolveScanOptions(
  input: ReactNativeWebScanOptions,
  cwd = process.cwd(),
): ResolvedScanOptions {
  const validated = parseConfigObject(input);
  if ((validated.url === undefined) === (validated.buildOutput === undefined)) {
    throw new ConfigurationError('configure exactly one of url or buildOutput');
  }
  let target: ResolvedScanOptions['target'];
  if (validated.url !== undefined) {
    let url: URL;
    try {
      url = new URL(validated.url);
    } catch {
      throw new ConfigurationError('url must be a parseable HTTP(S) URL');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new ConfigurationError('url must use http or https');
    }
    if (url.username.length > 0 || url.password.length > 0) {
      throw new ConfigurationError('url must not contain credentials');
    }
    target = { kind: 'url', url: url.toString() };
  } else {
    target = {
      kind: 'build-output',
      path: resolve(cwd, validated.buildOutput as string),
    };
  }
  return {
    mode: validated.mode ?? 'gate',
    target,
    outputDir: resolve(cwd, validated.outputDir ?? '.ariada/react-native-web'),
    browser: validated.browser ?? 'chromium',
    severityThreshold: validated.severityThreshold ?? 'serious',
    timeoutMs: validated.timeoutMs ?? 30_000,
  };
}
