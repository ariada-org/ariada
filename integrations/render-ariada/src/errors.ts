// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export class RenderAriadaError extends Error {
    readonly code: string;
    readonly details: unknown;
    constructor(code: string, message: string, details?: unknown, options?: ErrorOptions) {
        super(message, options);
        this.name = 'RenderAriadaError';
        this.code = code;
        this.details = details;
    }
}

export class ConfigurationError extends RenderAriadaError {
    constructor(message: string, details?: unknown) {
        super('E_CONFIGURATION', message, details);
        this.name = 'ConfigurationError';
    }
}

export class AriadaExecutionError extends RenderAriadaError {
    readonly cliExitCode: number;
    constructor(code: string, message: string, cliExitCode: number, details?: unknown, options?: ErrorOptions) {
        super(code, message, details, options);
        this.name = 'AriadaExecutionError';
        this.cliExitCode = cliExitCode;
    }
}
