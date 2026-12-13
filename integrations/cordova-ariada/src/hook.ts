// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/hook.js` and `dist/hook.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { resolve } from 'node:path';

import { CordovaAriadaError } from './errors.js';
import { scanCordovaBundle } from './integration.js';
import type { CordovaScanResult, ScanCordovaOptions } from './types.js';

export interface CordovaHookContext {
  hook?: string;
  opts?: {
    projectRoot?: string;
  };
}

export interface CordovaHookOptions extends Omit<ScanCordovaOptions, 'projectRoot'> {
  stdout?: Pick<NodeJS.WritableStream, 'write'>;
}

export async function runCordovaHook(context: CordovaHookContext, options: CordovaHookOptions = {}): Promise<CordovaScanResult> {
  if (context.hook !== undefined && context.hook !== 'after_prepare') {
    throw new CordovaAriadaError('CORDOVA_CONTEXT_INVALID', `Cordova Ariada hook must run as after_prepare, received: ${context.hook}`);
  }
  const projectRoot = context.opts?.projectRoot;
  if (typeof projectRoot !== 'string' || projectRoot.trim() === '') {
    throw new CordovaAriadaError('CORDOVA_CONTEXT_INVALID', 'Cordova hook context is missing opts.projectRoot');
  }
  const { stdout = process.stdout, ...scanOptions } = options;
  const result = await scanCordovaBundle({
    ...scanOptions,
    projectRoot: resolve(projectRoot),
  });
  stdout.write(`[cordova-ariada] ${result.passed ? 'passed' : 'findings'}: ${result.findingCount}; report: ${result.reportPath}\n`);
  return result;
}

export default runCordovaHook;
