// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type MailerLiteAriadaErrorCode =
  | 'INVALID_INPUT'
  | 'FILE_INVALID'
  | 'PROCESS_FAILED'
  | 'PROCESS_TIMEOUT'
  | 'PROCESS_OUTPUT_LIMIT'
  | 'REPORT_INVALID';

export class MailerLiteAriadaError extends Error {
  readonly code: MailerLiteAriadaErrorCode;

  constructor(code: MailerLiteAriadaErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'MailerLiteAriadaError';
    this.code = code;
  }
}
