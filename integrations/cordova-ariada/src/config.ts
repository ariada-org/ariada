// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import { CordovaAriadaError } from './errors.js';
import { BROWSERS, MODES, SEVERITIES, type Browser, type CordovaAriadaConfig, type ResolvedCordovaAriadaConfig, type ScanCordovaOptions, type ScanMode, type Severity } from './types.js';

export const DEFAULT_CONFIG_FILE = 'ariada.cordova.json';

const CONFIG_KEYS = new Set([
  '$schema',
  'wwwDir',
  'entry',
  'reportDir',
  'mode',
  'severityThreshold',
  'browser',
  'timeoutMs',
  'domains',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): never {
  throw new CordovaAriadaError('CONFIG_INVALID', message);
}

function optionalString(value: unknown, key: string, path: string): string | undefined {
  if (value === undefined)
    return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    return invalid(`${path}: ${key} must be a non-empty string`);
  }
  return value;
}

function optionalEnum<T extends string>(value: unknown, key: string, path: string, allowed: readonly T[]): T | undefined {
  if (value === undefined)
    return undefined;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    return invalid(`${path}: ${key} must be one of ${allowed.join(', ')}`);
  }
  return value as T;
}

function parseJsonRecord(text: string, source: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  }
  catch (error) {
    throw new CordovaAriadaError('CONFIG_INVALID', `${source}: invalid JSON`, { cause: error });
  }
  if (!isRecord(parsed))
    invalid(`${source}: configuration must be a JSON object`);
  return parsed;
}

function assertKnownConfigKeys(parsed: Record<string, unknown>, source: string): void {
  for (const key of Object.keys(parsed)) {
    if (!CONFIG_KEYS.has(key))
      invalid(`${source}: unknown configuration key ${key}`);
  }
}

function parseTimeoutMs(value: unknown, source: string): number | undefined {
  if (value === undefined)
    return undefined;
  if (!Number.isInteger(value) || (value as number) < 1_000 || (value as number) > 300_000) {
    invalid(`${source}: timeoutMs must be an integer from 1000 through 300000`);
  }
  return value as number;
}

function parseDomains(value: unknown, source: string): string[] | undefined {
  if (value === undefined)
    return undefined;
  if (!Array.isArray(value) || value.length === 0) {
    invalid(`${source}: domains must be a non-empty array`);
  }
  const normalized = (value as unknown[]).map((domain, index) => {
    if (typeof domain !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(domain)) {
      return invalid(`${source}: domains[${index}] is not a valid domain id`);
    }
    return domain;
  });
  if (new Set(normalized).size !== normalized.length) {
    invalid(`${source}: domains must not contain duplicates`);
  }
  return normalized;
}

export function parseCordovaAriadaConfig(text: string, source = DEFAULT_CONFIG_FILE): CordovaAriadaConfig {
  const parsed = parseJsonRecord(text, source);
  assertKnownConfigKeys(parsed, source);
  const config: CordovaAriadaConfig = {};
  const schema = optionalString(parsed['$schema'], '$schema', source);
  const wwwDir = optionalString(parsed['wwwDir'], 'wwwDir', source);
  const entry = optionalString(parsed['entry'], 'entry', source);
  const reportDir = optionalString(parsed['reportDir'], 'reportDir', source);
  const mode = optionalEnum(parsed['mode'], 'mode', source, MODES) as ScanMode | undefined;
  const severity = optionalEnum(parsed['severityThreshold'], 'severityThreshold', source, SEVERITIES) as Severity | undefined;
  const browser = optionalEnum(parsed['browser'], 'browser', source, BROWSERS) as Browser | undefined;
  if (schema !== undefined)
    config.$schema = schema;
  if (wwwDir !== undefined)
    config.wwwDir = wwwDir;
  if (entry !== undefined)
    config.entry = entry;
  if (reportDir !== undefined)
    config.reportDir = reportDir;
  if (mode !== undefined)
    config.mode = mode;
  if (severity !== undefined)
    config.severityThreshold = severity;
  if (browser !== undefined)
    config.browser = browser;
  const timeout = parseTimeoutMs(parsed['timeoutMs'], source);
  if (timeout !== undefined)
    config.timeoutMs = timeout;
  const domains = parseDomains(parsed['domains'], source);
  if (domains !== undefined)
    config.domains = domains;
  return config;
}

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

export function resolveInsideProject(projectRoot: string, value: string, label: string): string {
  const root = resolve(projectRoot);
  const candidate = resolve(root, value);
  if (!isInside(root, candidate)) {
    throw new CordovaAriadaError('PATH_OUTSIDE_PROJECT', `${label} must remain inside the Cordova project: ${candidate}`);
  }
  return candidate;
}

export async function loadCordovaAriadaConfig(projectRoot: string, configPath?: string): Promise<CordovaAriadaConfig> {
  const root = resolve(projectRoot);
  const path = resolveInsideProject(root, configPath ?? DEFAULT_CONFIG_FILE, 'configPath');
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  }
  catch (error) {
    if (!configPath && isNodeError(error) && error.code === 'ENOENT')
      return {};
    throw new CordovaAriadaError('CONFIG_NOT_FOUND', `Cannot read configuration: ${path}`, {
      cause: error,
    });
  }
  const [realRoot, realConfig] = await Promise.all([realpath(root), realpath(path)]);
  if (!isInside(realRoot, realConfig)) {
    throw new CordovaAriadaError('PATH_OUTSIDE_PROJECT', `configPath resolves outside the Cordova project: ${realConfig}`);
  }
  return parseCordovaAriadaConfig(text, path);
}

export function resolveWwwOutput(projectRoot: string, config: CordovaAriadaConfig = {}, explicitWwwDir?: string): string {
  return resolveInsideProject(projectRoot, explicitWwwDir ?? config.wwwDir ?? 'www', 'wwwDir');
}

export function resolveReportOutput(projectRoot: string, config: CordovaAriadaConfig = {}, explicitReportDir?: string): string {
  return resolveInsideProject(projectRoot, explicitReportDir ?? config.reportDir ?? '.ariada/cordova', 'reportDir');
}

export async function readCordovaContentEntry(projectRoot: string): Promise<string> {
  const configXml = resolveInsideProject(projectRoot, 'config.xml', 'config.xml');
  let xml: string;
  try {
    xml = await readFile(configXml, 'utf8');
  }
  catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT')
      return 'index.html';
    throw new CordovaAriadaError('CONFIG_INVALID', `Cannot read ${configXml}`, { cause: error });
  }
  const match = /<content\b[^>]*\bsrc\s*=\s*(["'])(.*?)\1/i.exec(xml);
  return match?.[2] ? decodeXmlAttribute(match[2] as string) : 'index.html';
}

export function resolveCordovaSettings(projectRoot: string, config: CordovaAriadaConfig, options: Omit<ScanCordovaOptions, 'projectRoot' | 'configPath' | 'invocation' | 'runner'>, cordovaEntry = 'index.html'): ResolvedCordovaAriadaConfig {
  return {
    projectRoot: resolve(projectRoot),
    wwwDir: resolveWwwOutput(projectRoot, config, options.wwwDir),
    entry: options.entry ?? config.entry ?? cordovaEntry,
    reportDir: resolveReportOutput(projectRoot, config, options.reportDir),
    mode: options.mode ?? config.mode ?? 'gate',
    severityThreshold: options.severityThreshold ?? config.severityThreshold ?? 'moderate',
    browser: options.browser ?? config.browser ?? 'chromium',
    timeoutMs: options.timeoutMs ?? config.timeoutMs ?? 30_000,
    domains: [...(options.domains ?? config.domains ?? ['accessibility'])],
  };
}

function decodeXmlAttribute(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|quot|apos|lt|gt);/gi, (entity: string, code: string) => {
    const lower = code.toLowerCase();
    if (lower === 'amp')
      return '&';
    if (lower === 'quot')
      return '"';
    if (lower === 'apos')
      return "'";
    if (lower === 'lt')
      return '<';
    if (lower === 'gt')
      return '>';
    const numeric = lower.startsWith('#x')
      ? Number.parseInt(lower.slice(2), 16)
      : Number.parseInt(lower.slice(1), 10);
    return Number.isFinite(numeric) ? String.fromCodePoint(numeric) : entity;
  });
}

function isNodeError(error: unknown): error is Error & { code: string } {
  return error instanceof Error && 'code' in error;
}
