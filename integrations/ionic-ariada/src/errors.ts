// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type IonicAriadaErrorCode = "INVALID_CONFIG" | "TARGET_NOT_FOUND" | "TARGET_AMBIGUOUS" | "SERVER_FAILED" | "SUBPROCESS_FAILED" | "ARIADA_EXECUTION_FAILED" | "INVALID_ARIADA_JSON";

export class IonicAriadaError extends Error {
  readonly code: IonicAriadaErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: IonicAriadaErrorCode, message: string, details?: Readonly<Record<string, unknown>>, options?: ErrorOptions) {
    super(message, options);
    this.name = "IonicAriadaError";
    this.code = code;
    this.details = details;
  }
}
