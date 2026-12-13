// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type WrapperErrorCode = "E_CONFIG" | "E_TARGET" | "E_SUBPROCESS" | "E_ARIADA_EXECUTION" | "E_REPORT_INVALID" | "E_APP_SPEC_INVALID" | "E_INTERNAL";

export class WrapperError extends Error {
    readonly code: WrapperErrorCode;
    readonly details: Readonly<Record<string, unknown>>;

    constructor(code: WrapperErrorCode, message: string, details: Readonly<Record<string, unknown>> = {}, options?: ErrorOptions) {
        super(message, options);
        this.name = "WrapperError";
        this.code = code;
        this.details = details;
    }
}

export interface WrapperErrorPayload {
    readonly $schema: "https://ariada.org/schemas/do-app-wrapper-error.v1.json";
    readonly level: "error";
    readonly code: WrapperErrorCode;
    readonly message: string;
    readonly details: Readonly<Record<string, unknown>>;
}

export function toWrapperErrorPayload(error: unknown): WrapperErrorPayload {
    if (error instanceof WrapperError) {
        return {
            $schema: "https://ariada.org/schemas/do-app-wrapper-error.v1.json",
            level: "error",
            code: error.code,
            message: error.message,
            details: error.details,
        };
    }
    if (error instanceof Error) {
        return {
            $schema: "https://ariada.org/schemas/do-app-wrapper-error.v1.json",
            level: "error",
            code: "E_INTERNAL",
            message: error.message,
            details: { name: error.name },
        };
    }
    return {
        $schema: "https://ariada.org/schemas/do-app-wrapper-error.v1.json",
        level: "error",
        code: "E_INTERNAL",
        message: String(error),
        details: {},
    };
}
