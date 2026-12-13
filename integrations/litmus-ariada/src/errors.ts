// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type LitmusAriadaErrorCode = 'INVALID_INPUT' | 'PROVIDER_FAILED' | 'REPORT_INVALID' | 'SCANNER_FAILED' | 'SCANNER_TIMEOUT';

export class LitmusAriadaError extends Error {
    readonly code: LitmusAriadaErrorCode;
    readonly name = 'LitmusAriadaError';
    constructor(code: LitmusAriadaErrorCode, message: string, options?: ErrorOptions) {
        super(message, options);
        this.code = code;
    }
}
