// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { ElectronScanResult, ProcessResult } from './types.js';

export type ElectronAriadaErrorCode =
  | 'CONFIG_NOT_FOUND'
  | 'CONFIG_INVALID'
  | 'PATH_OUTSIDE_PROJECT'
  | 'TARGET_INVALID'
  | 'OUTPUT_INVALID'
  | 'SERVER_FAILED'
  | 'ARIADA_CLI_NOT_FOUND'
  | 'ARIADA_PROCESS_FAILED'
  | 'ARIADA_PROCESS_TIMEOUT'
  | 'ARIADA_PROCESS_OUTPUT_LIMIT'
  | 'ARIADA_REPORT_MISSING'
  | 'ARIADA_REPORT_INVALID'
  | 'ARIADA_GATE_FAILED';

export class ElectronAriadaError extends Error {
  readonly code: ElectronAriadaErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: ElectronAriadaErrorCode, message: string, details: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.name = 'ElectronAriadaError';
    this.code = code;
    this.details = details;
  }
}

export class AriadaProcessError extends ElectronAriadaError {
  readonly processResult?: ProcessResult;

  constructor(message: string, processResult?: ProcessResult) {
    super('ARIADA_PROCESS_FAILED', message, {
      ...(processResult ? { exitCode: processResult.exitCode, signal: processResult.signal } : {}),
    });
    this.name = 'AriadaProcessError';
    if (processResult) this.processResult = processResult;
  }
}

export class AriadaGateError extends ElectronAriadaError {
  readonly result: ElectronScanResult;

  constructor(result: ElectronScanResult) {
    super(
      'ARIADA_GATE_FAILED',
      `Ariada gate failed with ${result.findingCount} total finding${result.findingCount === 1 ? '' : 's'}`,
      { cliExitCode: result.cliExitCode, reportPath: result.reportPath },
    );
    this.name = 'AriadaGateError';
    this.result = result;
  }
}
