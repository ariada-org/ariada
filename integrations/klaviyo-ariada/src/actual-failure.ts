// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/actual-failure.js` and `dist/actual-failure.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

import { KlaviyoAriadaError } from './errors.js';

export interface ActualFailureClassification {
  readonly exitCode: 2 | 3;
  readonly output: string;
}

const MAX_BROWSER_DIAGNOSTIC_BYTES = 64 * 1024;

const BROWSER_ABSENCE_PATTERNS = [
  /executable doesn't exist/i,
  /browser(?: executable)? (?:was )?(?:not found|not installed|missing)/i,
  /browsertype\.launch[^]*?(?:executable|browser)/i,
  /failed to launch (?:chromium|firefox|webkit|browser)/i,
  /playwright install/i,
];

function boundedDetailsStderr(error: unknown): string {
  if (!(error instanceof KlaviyoAriadaError)) {
    return '';
  }
  const stderr = error.details['stderr'];
  if (typeof stderr !== 'string') {
    return '';
  }
  return Buffer.from(stderr, 'utf8').subarray(0, MAX_BROWSER_DIAGNOSTIC_BYTES).toString('utf8');
}

export function classifyActualFailure(error: unknown): ActualFailureClassification {
  const message = error instanceof Error ? error.message : '';
  const boundedDiagnostic = `${message}\n${boundedDetailsStderr(error)}`;
  if (BROWSER_ABSENCE_PATTERNS.some((pattern) => pattern.test(boundedDiagnostic))) {
    return {
      exitCode: 2,
      output: 'ACTUAL BLOCKED: @ariada-org/cli reported that no compatible preinstalled Playwright browser is available; browser download remains disabled.',
    };
  }
  return {
    exitCode: 3,
    output: `ACTUAL FAILED: ${error instanceof KlaviyoAriadaError ? error.code : 'UNEXPECTED_ERROR'}`,
  };
}
