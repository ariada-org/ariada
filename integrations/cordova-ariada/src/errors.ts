// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { CordovaScanResult, ProcessResult } from './types.js';

export type CordovaAriadaErrorCode = 'CONFIG_INVALID' | 'CONFIG_NOT_FOUND' | 'PATH_OUTSIDE_PROJECT' | 'WWW_NOT_FOUND' | 'ENTRY_INVALID' | 'ARIADA_CLI_NOT_FOUND' | 'ARIADA_PROCESS_FAILED' | 'ARIADA_PROCESS_TIMEOUT' | 'ARIADA_OUTPUT_LIMIT' | 'ARIADA_REPORT_INVALID' | 'CORDOVA_CONTEXT_INVALID';

export class CordovaAriadaError extends Error {
  readonly code: CordovaAriadaErrorCode;
  override readonly name: string = 'CordovaAriadaError';

  constructor(code: CordovaAriadaErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

export class AriadaProcessError extends CordovaAriadaError {
  readonly processResult?: ProcessResult | undefined;
  override readonly name: string = 'AriadaProcessError';

  constructor(message: string, processResult?: ProcessResult | undefined, options?: ErrorOptions) {
    super('ARIADA_PROCESS_FAILED', message, options);
    this.processResult = processResult;
  }
}

export class AriadaGateError extends Error {
  readonly result: CordovaScanResult;
  override readonly name: string = 'AriadaGateError';

  constructor(result: CordovaScanResult) {
    super(`Ariada gate failed with ${result.findingCount} finding(s); report: ${result.reportPath}`);
    this.result = result;
  }
}
