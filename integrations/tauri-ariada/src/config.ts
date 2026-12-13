// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';

export const FRONTEND_SOURCES = ['auto', 'dev', 'dist'] as const;
export type FrontendSource = (typeof FRONTEND_SOURCES)[number];
export const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
export type BrowserName = (typeof BROWSERS)[number];
export const SEVERITIES = ['minor', 'moderate', 'serious', 'critical'] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface IntegrationConfig {
  tauriConfig?: string;
  source?: FrontendSource;
  projectRoot?: string;
  devUrl?: string;
  frontendDist?: string;
  outputDir?: string;
  ariadaCli?: string;
  ariadaConfig?: string;
  severityThreshold?: Severity;
  browser?: BrowserName;
  timeoutMs?: number;
  domains?: readonly string[];
}

export interface LoadedIntegrationConfig {
  readonly path: string;
  readonly directory: string;
  readonly config: IntegrationConfig;
}

export interface ResolveFrontendOptions {
  readonly tauriConfigPath?: string;
  readonly tauriConfig?: unknown;
  readonly configDirectory?: string;
  readonly projectRoot?: string;
  readonly source?: FrontendSource;
  readonly devUrl?: string;
  readonly frontendDist?: string;
}

interface FrontendTargetBase {
  readonly projectRoot: string;
  readonly configDirectory: string;
  readonly configPath?: string;
}

export interface DevUrlTarget extends FrontendTargetBase {
  readonly kind: 'url';
  readonly source: 'devUrl';
  readonly url: string;
}

export interface FrontendDistTarget extends FrontendTargetBase {
  readonly kind: 'directory';
  readonly source: 'frontendDist';
  readonly directory: string;
  readonly indexFile: string;
}

export type FrontendTarget = DevUrlTarget | FrontendDistTarget;

export class TauriConfigError extends Error {
  override readonly name = 'TauriConfigError';
}

const INTEGRATION_KEYS = new Set([
  'tauriConfig',
  'source',
  'projectRoot',
  'devUrl',
  'frontendDist',
  'outputDir',
  'ariadaCli',
  'ariadaConfig',
  'severityThreshold',
  'browser',
  'timeoutMs',
  'domains',
]);

export async function loadIntegrationConfig(path: string): Promise<LoadedIntegrationConfig> {
  const absolutePath = resolve(path);
  const parsed = await readJsonFile(absolutePath, 'Ariada Tauri config');
  const record = requireRecord(parsed, 'Ariada Tauri config');
  assertKnownIntegrationKeys(record);
  const config: IntegrationConfig = {};
  assignOptionalStringFields(record, config);
  assignEnumFields(record, config);
  const timeoutMs = readTimeoutMs(record);
  if (timeoutMs !== undefined) config.timeoutMs = timeoutMs;
  const domains = readDomains(record);
  if (domains !== undefined) config.domains = domains;
  return {
    path: absolutePath,
    directory: dirname(absolutePath),
    config,
  };
}

function assertKnownIntegrationKeys(record: Record<string, unknown>): void {
  for (const key of Object.keys(record)) {
    if (!INTEGRATION_KEYS.has(key)) {
      throw new TauriConfigError(`Ariada Tauri config contains unknown key ${JSON.stringify(key)}`);
    }
  }
}

function assignOptionalStringFields(
  record: Record<string, unknown>,
  config: IntegrationConfig,
): void {
  const tauriConfig = optionalString(record, 'tauriConfig');
  if (tauriConfig !== undefined) config.tauriConfig = tauriConfig;
  const projectRoot = optionalString(record, 'projectRoot');
  if (projectRoot !== undefined) config.projectRoot = projectRoot;
  const devUrl = optionalString(record, 'devUrl');
  if (devUrl !== undefined) config.devUrl = devUrl;
  const frontendDist = optionalString(record, 'frontendDist');
  if (frontendDist !== undefined) config.frontendDist = frontendDist;
  const outputDir = optionalString(record, 'outputDir');
  if (outputDir !== undefined) config.outputDir = outputDir;
  const ariadaCli = optionalString(record, 'ariadaCli');
  if (ariadaCli !== undefined) config.ariadaCli = ariadaCli;
  const ariadaConfig = optionalString(record, 'ariadaConfig');
  if (ariadaConfig !== undefined) config.ariadaConfig = ariadaConfig;
}

function assignEnumFields(record: Record<string, unknown>, config: IntegrationConfig): void {
  const source = optionalEnum(record, 'source', FRONTEND_SOURCES);
  if (source !== undefined) config.source = source;
  const browser = optionalEnum(record, 'browser', BROWSERS);
  if (browser !== undefined) config.browser = browser;
  const severity = optionalEnum(record, 'severityThreshold', SEVERITIES);
  if (severity !== undefined) config.severityThreshold = severity;
}

function readTimeoutMs(record: Record<string, unknown>): number | undefined {
  if (record['timeoutMs'] === undefined) return undefined;
  const timeoutMs = record['timeoutMs'];
  if (
    !Number.isInteger(timeoutMs) ||
    typeof timeoutMs !== 'number' ||
    timeoutMs <= 0 ||
    timeoutMs > 600_000
  ) {
    throw new TauriConfigError('timeoutMs must be an integer from 1 through 600000');
  }
  return timeoutMs;
}

function readDomains(record: Record<string, unknown>): string[] | undefined {
  if (record['domains'] === undefined) return undefined;
  return requireUniqueStrings(record['domains'], 'domains', true);
}

export async function resolveFrontend(
  options: ResolveFrontendOptions,
): Promise<FrontendTarget> {
  if (options.tauriConfigPath !== undefined && options.tauriConfig !== undefined) {
    throw new TauriConfigError('Provide tauriConfigPath or tauriConfig, not both');
  }
  const configSource = await readTauriConfigSource(options);
  const { configDirectory, projectRoot } = await resolveProjectLayout(options, configSource);
  const selection = frontendSelection(options, configSource.rawConfig);
  const base: FrontendTargetBase = {
    projectRoot,
    configDirectory,
    ...(configSource.configPath === undefined ? {} : { configPath: configSource.configPath }),
  };
  if (selection.selected === 'dev') {
    return devUrlTarget(base, selection.configuredDevUrl);
  }
  const frontendDist = requireFrontendDistPath(selection.configuredFrontendDist);
  const { directory, indexFile } = await resolveFrontendDist(
    projectRoot,
    configDirectory,
    frontendDist,
  );
  return {
    ...base,
    kind: 'directory',
    source: 'frontendDist',
    directory,
    indexFile,
  };
}

interface TauriConfigSource {
  readonly rawConfig: unknown;
  readonly configPath?: string;
  readonly lexicalConfigDirectory: string;
}

async function readTauriConfigSource(
  options: ResolveFrontendOptions,
): Promise<TauriConfigSource> {
  if (options.tauriConfigPath !== undefined) {
    const requestedPath = resolve(options.tauriConfigPath);
    let configPath: string;
    try {
      configPath = await realpath(requestedPath);
    } catch (error) {
      throw pathError(`Cannot resolve Tauri config ${requestedPath}`, error);
    }
    const rawConfig = await readJsonFile(configPath, 'tauri.conf.json');
    return { rawConfig, configPath, lexicalConfigDirectory: dirname(requestedPath) };
  }
  if (options.tauriConfig !== undefined) {
    return {
      rawConfig: options.tauriConfig,
      lexicalConfigDirectory: resolve(options.configDirectory ?? process.cwd()),
    };
  }
  throw new TauriConfigError('A Tauri config path or explicit Tauri config object is required');
}

interface ProjectLayout {
  readonly configDirectory: string;
  readonly projectRoot: string;
}

async function resolveProjectLayout(
  options: ResolveFrontendOptions,
  configSource: TauriConfigSource,
): Promise<ProjectLayout> {
  const configDirectory = await requireDirectory(
    configSource.configPath === undefined
      ? configSource.lexicalConfigDirectory
      : dirname(configSource.configPath),
    'Tauri config directory',
  );
  const inferredProjectRoot =
    basename(configSource.lexicalConfigDirectory) === 'src-tauri'
      ? dirname(configSource.lexicalConfigDirectory)
      : configSource.lexicalConfigDirectory;
  const projectRoot = await requireDirectory(
    resolve(options.projectRoot ?? inferredProjectRoot),
    'Tauri project root',
  );
  requireContained(projectRoot, configDirectory, 'Tauri config directory');
  return { configDirectory, projectRoot };
}

interface FrontendSelection {
  readonly selected: 'dev' | 'dist';
  readonly configuredDevUrl: unknown;
  readonly configuredFrontendDist: unknown;
}

function frontendSelection(
  options: ResolveFrontendOptions,
  rawConfig: unknown,
): FrontendSelection {
  const root = requireRecord(rawConfig, 'tauri.conf.json');
  const buildValue = root['build'];
  const build: Record<string, unknown> =
    buildValue === undefined ? {} : requireRecord(buildValue, 'tauri.conf.json build');
  const configuredDevUrl = options.devUrl ?? build['devUrl'];
  const configuredFrontendDist = options.frontendDist ?? build['frontendDist'];
  const source = options.source ?? 'auto';
  const selected =
    source === 'auto' ? (configuredDevUrl !== undefined ? 'dev' : 'dist') : source;
  return { selected, configuredDevUrl, configuredFrontendDist };
}

function devUrlTarget(base: FrontendTargetBase, configuredDevUrl: unknown): DevUrlTarget {
  if (typeof configuredDevUrl !== 'string' || configuredDevUrl.trim() === '') {
    throw new TauriConfigError('build.devUrl must be a non-empty string when source is dev');
  }
  return {
    ...base,
    kind: 'url',
    source: 'devUrl',
    url: normalizeLoopbackUrl(configuredDevUrl),
  };
}

function requireFrontendDistPath(configuredFrontendDist: unknown): string {
  if (typeof configuredFrontendDist !== 'string' || configuredFrontendDist.trim() === '') {
    throw new TauriConfigError(
      'build.frontendDist must be one local directory path when source is dist; URL and path-list variants are unsupported',
    );
  }
  if (configuredFrontendDist.includes('\0')) {
    throw new TauriConfigError('build.frontendDist must not contain a NUL byte');
  }
  if (
    !isAbsolute(configuredFrontendDist) &&
    /^[a-z][a-z\d+.-]*:/i.test(configuredFrontendDist)
  ) {
    throw new TauriConfigError(
      'build.frontendDist URLs and custom protocols are not local build output',
    );
  }
  return configuredFrontendDist;
}

async function resolveFrontendDist(
  projectRoot: string,
  configDirectory: string,
  frontendDistPath: string,
): Promise<{ directory: string; indexFile: string }> {
  const directory = await requireDirectory(
    resolve(configDirectory, frontendDistPath),
    'build.frontendDist',
  );
  requireContained(projectRoot, directory, 'build.frontendDist');
  let indexFile: string;
  try {
    indexFile = await realpath(join(directory, 'index.html'));
  } catch (error) {
    throw pathError(
      `build.frontendDist has no readable index.html at ${join(directory, 'index.html')}`,
      error,
    );
  }
  requireContained(directory, indexFile, 'build.frontendDist index.html');
  const indexStats = await stat(indexFile);
  if (!indexStats.isFile()) {
    throw new TauriConfigError(`build.frontendDist index is not a regular file: ${indexFile}`);
  }
  return { directory, indexFile };
}

export function normalizeLoopbackUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch (error) {
    throw new TauriConfigError(
      `build.devUrl is not a valid absolute URL: ${errorMessage(error)}`,
    );
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new TauriConfigError('build.devUrl must use http: or https:');
  }
  if (url.username !== '' || url.password !== '') {
    throw new TauriConfigError('build.devUrl must not contain credentials');
  }
  if (!isLoopbackHostname(url.hostname)) {
    throw new TauriConfigError(
      `build.devUrl must be loopback-only (localhost, 127.0.0.0/8, or ::1), got ${url.hostname}`,
    );
  }
  return url.href;
}

export function isLoopbackHostname(input: string): boolean {
  const hostname = input.toLowerCase().replace(/\.$/, '');
  if (hostname === 'localhost' || hostname === '::1' || hostname === '[::1]') return true;
  const match = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  return match !== null && match.slice(1).every((part) => Number(part) <= 255);
}

function requireContained(parent: string, candidate: string, label: string): void {
  const rel = relative(parent, candidate);
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) return;
  throw new TauriConfigError(`${label} escapes Tauri project root: ${candidate}`);
}

async function requireDirectory(path: string, label: string): Promise<string> {
  let canonical: string;
  try {
    canonical = await realpath(path);
  } catch (error) {
    throw pathError(`Cannot resolve ${label} ${path}`, error);
  }
  const info = await stat(canonical);
  if (!info.isDirectory())
    throw new TauriConfigError(`${label} is not a directory: ${canonical}`);
  return canonical;
}

async function readJsonFile(path: string, label: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw pathError(`Cannot read ${label} at ${path}`, error);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new TauriConfigError(`${label} is not strict JSON: ${errorMessage(error)}`);
  }
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TauriConfigError(`${label} must be a JSON object`);
  }
  return value as Record<string, unknown>;
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TauriConfigError(`${key} must be a non-empty string`);
  }
  return value;
}

function optionalEnum<T extends string>(
  record: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
): T | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new TauriConfigError(`${key} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function requireUniqueStrings(value: unknown, label: string, requireOne: boolean): string[] {
  if (!Array.isArray(value) || (requireOne && value.length === 0)) {
    throw new TauriConfigError(`${label} must be a non-empty string array`);
  }
  const strings = value.map((entry, index) => {
    if (typeof entry !== 'string' || entry.trim() === '') {
      throw new TauriConfigError(`${label}[${index}] must be a non-empty string`);
    }
    return entry;
  });
  if (new Set(strings).size !== strings.length) {
    throw new TauriConfigError(`${label} must not contain duplicates`);
  }
  return strings;
}

function pathError(prefix: string, error: unknown): TauriConfigError {
  return new TauriConfigError(`${prefix}: ${errorMessage(error)}`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
