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

import { ElectronAriadaError } from './errors.js';
import type { AriadaSeverity } from './report.js';
import { isPathInside, normalizeRendererUrl, resolveProjectPath, resolveProjectRoot, resolveRendererPathTarget, type ResolvedRendererTarget } from './target.js';
import type { AriadaBrowser, ScanElectronRendererOptions, ScanMode } from './types.js';

export interface ElectronAriadaFileConfig {
  readonly renderer:
    | {
        readonly url: string;
      }
    | {
        readonly path: string;
      };
  readonly outputDir?: string;
  readonly mode?: ScanMode;
  readonly browser?: AriadaBrowser;
  readonly severityThreshold?: AriadaSeverity;
  readonly timeoutMs?: number;
}

export interface ResolvedElectronSettings {
  readonly projectRoot: string;
  readonly configPath?: string;
  readonly target: ResolvedRendererTarget;
  readonly outputDir: string;
  readonly mode: ScanMode;
  readonly browser: AriadaBrowser;
  readonly severityThreshold: AriadaSeverity;
  readonly timeoutMs: number;
}

const DEFAULT_CONFIG_NAME = 'ariada.electron.json';
const DEFAULT_OUTPUT_DIR = '.ariada/electron';
const MAX_CONFIG_BYTES = 1024 * 1024;
const TOP_LEVEL_KEYS = new Set([
  '$schema',
  'renderer',
  'outputDir',
  'mode',
  'browser',
  'severityThreshold',
  'timeoutMs',
]);

function recordAt(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ElectronAriadaError('CONFIG_INVALID', `${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ElectronAriadaError('CONFIG_INVALID', `${path} must be a non-empty string`);
  }
  return value;
}

function assertKnownKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length > 0) {
    throw new ElectronAriadaError('CONFIG_INVALID', `${path} contains unsupported key${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}`);
  }
}

function parseRenderer(source: Record<string, unknown>): ElectronAriadaFileConfig['renderer'] {
  const renderer = recordAt(source['renderer'], '$.renderer');
  assertKnownKeys(renderer, new Set(['url', 'path']), '$.renderer');
  const hasUrl = renderer['url'] !== undefined;
  const hasPath = renderer['path'] !== undefined;
  if (hasUrl === hasPath) {
    throw new ElectronAriadaError('CONFIG_INVALID', '$.renderer must contain exactly one of url or path');
  }
  return hasUrl
    ? { url: nonEmptyString(renderer['url'], '$.renderer.url') }
    : { path: nonEmptyString(renderer['path'], '$.renderer.path') };
}

function optionalNonEmptyString(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : nonEmptyString(value, path);
}

function optionalChoice<T extends string>(
  value: unknown,
  allowed: readonly T[],
  path: string,
  expectation: string,
): T | undefined {
  if (value === undefined) return undefined;
  if (!allowed.includes(value as T)) {
    throw new ElectronAriadaError('CONFIG_INVALID', `${path} must be ${expectation}`);
  }
  return value as T;
}

function optionalTimeoutMs(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1000 || value > 600_000) {
    throw new ElectronAriadaError('CONFIG_INVALID', '$.timeoutMs must be an integer between 1000 and 600000');
  }
  return value;
}

export function parseElectronAriadaConfig(value: unknown): ElectronAriadaFileConfig {
  const source = recordAt(value, '$');
  assertKnownKeys(source, TOP_LEVEL_KEYS, '$');
  if (source['$schema'] !== undefined) nonEmptyString(source['$schema'], '$.$schema');
  const parsedRenderer = parseRenderer(source);
  const outputDir = optionalNonEmptyString(source['outputDir'], '$.outputDir');
  const mode = optionalChoice(source['mode'], ['gate', 'report'] as const, '$.mode', 'gate or report');
  const browser = optionalChoice(
    source['browser'],
    ['chromium', 'firefox', 'webkit'] as const,
    '$.browser',
    'chromium, firefox, or webkit',
  );
  const severityThreshold = optionalChoice(
    source['severityThreshold'],
    ['minor', 'moderate', 'serious', 'critical'] as const,
    '$.severityThreshold',
    'minor, moderate, serious, or critical',
  );
  const timeoutMs = optionalTimeoutMs(source['timeoutMs']);
  return {
    renderer: parsedRenderer,
    ...(outputDir !== undefined ? { outputDir } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(browser !== undefined ? { browser } : {}),
    ...(severityThreshold !== undefined ? { severityThreshold } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
  };
}

async function loadConfig(
  projectRoot: string,
  explicitConfigPath?: string,
): Promise<{ config?: ElectronAriadaFileConfig; configPath?: string }> {
  const candidate = resolveProjectPath(projectRoot, explicitConfigPath ?? DEFAULT_CONFIG_NAME, 'configPath');
  let source: string;
  try {
    const canonical = await realpath(candidate);
    if (!isPathInside(projectRoot, canonical)) {
      throw new ElectronAriadaError('PATH_OUTSIDE_PROJECT', 'configPath resolves through a symlink outside the Electron project root');
    }
    source = await readFile(canonical, 'utf8');
    if (Buffer.byteLength(source) > MAX_CONFIG_BYTES) {
      throw new ElectronAriadaError('CONFIG_INVALID', 'Electron Ariada config exceeds 1 MiB');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(source);
    }
    catch (error) {
      throw new ElectronAriadaError('CONFIG_INVALID', `Invalid JSON in ${canonical}`, {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    return { config: parseElectronAriadaConfig(parsed), configPath: canonical };
  }
  catch (error) {
    if (error instanceof ElectronAriadaError) throw error;
    const code = (error as { code?: unknown }).code;
    if (!explicitConfigPath && code === 'ENOENT') return {};
    throw new ElectronAriadaError('CONFIG_NOT_FOUND', `Electron Ariada config is not readable: ${candidate}`, { cause: error instanceof Error ? error.message : String(error) });
  }
}

function validateOptionEnums(options: ScanElectronRendererOptions): void {
  if (options.mode !== undefined && options.mode !== 'gate' && options.mode !== 'report') {
    throw new ElectronAriadaError('CONFIG_INVALID', 'mode must be gate or report');
  }
  if (
    options.browser !== undefined &&
    options.browser !== 'chromium' &&
    options.browser !== 'firefox' &&
    options.browser !== 'webkit'
  ) {
    throw new ElectronAriadaError('CONFIG_INVALID', 'browser must be chromium, firefox, or webkit');
  }
  if (
    options.severityThreshold !== undefined &&
    options.severityThreshold !== 'minor' &&
    options.severityThreshold !== 'moderate' &&
    options.severityThreshold !== 'serious' &&
    options.severityThreshold !== 'critical'
  ) {
    throw new ElectronAriadaError('CONFIG_INVALID', 'severityThreshold is invalid');
  }
  if (
    options.timeoutMs !== undefined &&
    (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs < 1000 || options.timeoutMs > 600_000)
  ) {
    throw new ElectronAriadaError('CONFIG_INVALID', 'timeoutMs must be an integer between 1000 and 600000');
  }
}

export async function resolveElectronSettings(options: ScanElectronRendererOptions = {}): Promise<ResolvedElectronSettings> {
  validateOptionEnums(options);
  const projectRoot = await resolveProjectRoot(options.projectRoot);
  const loaded = await loadConfig(projectRoot, options.configPath);
  const hasExplicitUrl = options.rendererUrl !== undefined;
  const hasExplicitPath = options.rendererPath !== undefined;
  if (hasExplicitUrl && hasExplicitPath) {
    throw new ElectronAriadaError('CONFIG_INVALID', 'Pass exactly one of rendererUrl or rendererPath');
  }
  const selectedRenderer: { readonly url: string } | { readonly path: string } | undefined = hasExplicitUrl
    ? { url: options.rendererUrl }
    : hasExplicitPath
      ? { path: options.rendererPath }
      : loaded.config?.renderer;
  if (!selectedRenderer) {
    throw new ElectronAriadaError('TARGET_INVALID', 'No renderer target configured; pass rendererUrl, rendererPath, or ariada.electron.json');
  }
  const target: ResolvedRendererTarget = 'url' in selectedRenderer
    ? { kind: 'url', url: normalizeRendererUrl(selectedRenderer.url) }
    : await resolveRendererPathTarget(projectRoot, selectedRenderer.path);
  const outputDir = resolveProjectPath(projectRoot, options.outputDir ?? loaded.config?.outputDir ?? DEFAULT_OUTPUT_DIR, 'outputDir');
  return {
    projectRoot,
    ...(loaded.configPath ? { configPath: loaded.configPath } : {}),
    target,
    outputDir,
    mode: options.mode ?? loaded.config?.mode ?? 'report',
    browser: options.browser ?? loaded.config?.browser ?? 'chromium',
    severityThreshold: options.severityThreshold ?? loaded.config?.severityThreshold ?? 'moderate',
    timeoutMs: options.timeoutMs ?? loaded.config?.timeoutMs ?? 30_000,
  };
}
