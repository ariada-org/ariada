// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner.js` and `dist/scanner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { DomainAnalyzer } from '@ariada-org/core-engine';

export const SCANNER_MODULE_ID = '@ariada-org/cli/scanner';
export const SCANNER_ROOT_MODULE_ID = '@ariada-org/cli';
export const CORE_SCANNER_MODULE_ID = '@ariada-org/core-playwright';
export const ANALYZER_MODULE_ID = '@ariada-org/rules-axe';

export interface ScannerOptions {
  readonly outputDir?: string;
  readonly browser?: 'chromium' | 'firefox' | 'webkit';
  readonly format?: 'human' | 'json' | 'both';
  readonly severityThreshold?: 'minor' | 'moderate' | 'serious' | 'critical';
  readonly timeoutMs?: number;
}

export type CoreScan = (url: string, options: Record<string, unknown>) => Promise<{
  readonly report: Record<string, unknown>;
}>;

export type RunScan = (
  url: string | undefined,
  options: ScannerOptions,
  stdout?: NodeJS.WritableStream,
  stderr?: NodeJS.WritableStream,
  coreScan?: CoreScan,
) => Promise<number>;

export interface LoadedScanner {
  readonly runScan: RunScan;
  readonly source: typeof SCANNER_MODULE_ID | typeof SCANNER_ROOT_MODULE_ID;
}

function exportedFunction<T>(module: unknown, name: string, specifier: string): T {
  if (module === null || typeof module !== 'object') {
    throw new TypeError(`${specifier} did not return an ESM module namespace`);
  }
  const value = (module as Record<string, unknown>)[name];
  if (typeof value !== 'function') throw new TypeError(`${specifier} does not export ${name}`);
  return value as T;
}

function supportsRootFallback(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const code = (error as { readonly code?: unknown }).code;
  const message = error instanceof Error ? error.message : '';
  const resolverReportedMissingExport = message.includes('"./scanner" is not exported') && message.includes('@ariada-org/cli');
  return (
    resolverReportedMissingExport ||
    ((code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' || code === 'ERR_MODULE_NOT_FOUND') &&
      (message.includes('/scanner') || message.includes(SCANNER_MODULE_ID)))
  );
}

export async function loadAriadaScanner(): Promise<LoadedScanner> {
  try {
    const scanner = await import(SCANNER_MODULE_ID);
    return {
      runScan: exportedFunction<RunScan>(scanner, 'runScan', SCANNER_MODULE_ID),
      source: SCANNER_MODULE_ID,
    };
  } catch (error) {
    if (!supportsRootFallback(error)) throw error;
  }
  const root = await import(SCANNER_ROOT_MODULE_ID);
  return {
    runScan: exportedFunction<RunScan>(root, 'runScan', SCANNER_ROOT_MODULE_ID),
    source: SCANNER_ROOT_MODULE_ID,
  };
}

export async function loadAriadaAnalyzer(): Promise<() => DomainAnalyzer> {
  const analyzer = await import(ANALYZER_MODULE_ID);
  return exportedFunction<() => DomainAnalyzer>(analyzer, 'createA11yAnalyzer', ANALYZER_MODULE_ID);
}

export async function loadPrivateTargetCoreScanner(): Promise<CoreScan> {
  const core = await import(CORE_SCANNER_MODULE_ID);
  const scan = exportedFunction<CoreScan>(core, 'scan', CORE_SCANNER_MODULE_ID);
  return async (url, options) => scan(url, { ...options, allowPrivate: true });
}
