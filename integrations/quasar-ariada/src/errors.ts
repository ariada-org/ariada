// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { QuasarAriadaResult } from './types.js';

export type QuasarAriadaErrorCode = 'E_CONFIG' | 'E_TARGET' | 'E_SERVE' | 'E_CLI' | 'E_REPORT' | 'E_GATE';
export class QuasarAriadaError extends Error {
    readonly code: QuasarAriadaErrorCode;
    constructor(code: QuasarAriadaErrorCode, message: string, options?: ErrorOptions) {
        super(message, options);
        this.name = 'QuasarAriadaError';
        this.code = code;
    }
}
export class AriadaInvocationError extends QuasarAriadaError {
    readonly exitCode: number | undefined;
    readonly stdout: string;
    readonly stderr: string;
    constructor(message: string, details: {
        exitCode?: number;
        stdout?: string;
        stderr?: string;
    } = {}, options?: ErrorOptions) {
        super('E_CLI', message, options);
        this.name = 'AriadaInvocationError';
        this.exitCode = details.exitCode;
        this.stdout = details.stdout ?? '';
        this.stderr = details.stderr ?? '';
    }
}
export class AriadaGateError extends QuasarAriadaError {
    readonly result: QuasarAriadaResult;
    constructor(result: QuasarAriadaResult) {
        super('E_GATE', `Ariada gate failed with ${result.findingCount} finding(s)`);
        this.name = 'AriadaGateError';
        this.result = result;
    }
}