// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type CapacitorAriadaErrorCode = 'CONFIG_NOT_FOUND' | 'CONFIG_AMBIGUOUS' | 'CONFIG_INVALID' | 'CONFIG_UNSUPPORTED' | 'TARGET_INVALID' | 'PATH_OUTSIDE_PROJECT' | 'WEB_BUNDLE_INVALID' | 'SERVER_FAILURE' | 'PROCESS_FAILURE' | 'ARIADA_FAILURE' | 'ARIADA_JSON_INVALID';

export class CapacitorAriadaError extends Error {
  readonly code: CapacitorAriadaErrorCode;
  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: CapacitorAriadaErrorCode, message: string, details?: Readonly<Record<string, unknown>>) {
    super(message);
    this.name = 'CapacitorAriadaError';
    this.code = code;
    this.details = details;
  }
}

export class AriadaInvocationError extends CapacitorAriadaError {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;

  constructor(input: {
    readonly message: string;
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
  }) {
    super('ARIADA_FAILURE', input.message, {
      exitCode: input.exitCode,
      signal: input.signal,
    });
    this.name = 'AriadaInvocationError';
    this.exitCode = input.exitCode;
    this.signal = input.signal;
    this.stdout = input.stdout;
    this.stderr = input.stderr;
  }
}
