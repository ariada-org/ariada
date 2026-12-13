// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export class AriadaScanParseError extends TypeError {
  readonly path: string;

  constructor(path: string, detail: string) {
    super(`Invalid Ariada CLI scan at ${path}: ${detail}`);
    this.name = 'AriadaScanParseError';
    this.path = path;
  }
}

export class AriadaProcessError extends Error {
  readonly exitCode?: number;
  readonly code: string;

  constructor(code: string, message: string, options: {
    readonly exitCode?: number;
    readonly cause?: unknown;
  } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AriadaProcessError';
    this.code = code;
    if (options.exitCode !== undefined) {
      this.exitCode = options.exitCode;
    }
  }
}

export class HubSpotRequestError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number = 400) {
    super(message);
    this.name = 'HubSpotRequestError';
    this.code = code;
    this.statusCode = statusCode;
  }
}
