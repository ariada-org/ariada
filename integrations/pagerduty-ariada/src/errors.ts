// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export class AriadaInputError extends Error {
    override readonly name = "AriadaInputError";
}
export class PagerDutyConfigError extends Error {
    override readonly name = "PagerDutyConfigError";
}
export class PagerDutyTransportError extends Error {
    override readonly name = "PagerDutyTransportError";
}
export class PagerDutyApiError extends Error {
    readonly statusCode: number;
    readonly responseBody: unknown;
    override readonly name = "PagerDutyApiError";
    constructor(message: string, statusCode: number, responseBody: unknown) {
        super(message);
        this.statusCode = statusCode;
        this.responseBody = responseBody;
    }
}
