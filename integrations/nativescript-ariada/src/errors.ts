// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type NativeScriptAriadaErrorCode = "CONFIG_INVALID" | "SOURCE_INVALID" | "SOURCE_OUTSIDE_ROOT" | "UNSAFE_URL" | "SERVER_FAILED" | "PROCESS_SPAWN_FAILED" | "PROCESS_TIMEOUT" | "PROCESS_OUTPUT_LIMIT" | "ARIADA_EXIT" | "ARIADA_OUTPUT_MISSING" | "ARIADA_JSON_INVALID" | "ARIADA_RESULT_MISMATCH";

export class NativeScriptAriadaError extends Error {
  readonly code: NativeScriptAriadaErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: NativeScriptAriadaErrorCode, message: string, options: {
    readonly details?: Readonly<Record<string, unknown>>;
    readonly cause?: unknown;
  } = {}) {
    super(message, "cause" in options ? { cause: options.cause } : undefined);
    this.name = "NativeScriptAriadaError";
    this.code = code;
    this.details = options.details ?? {};
  }
}
