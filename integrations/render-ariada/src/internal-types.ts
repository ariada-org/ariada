// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/internal-types.js` and `dist/internal-types.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

export type { AriadaImpactCounts, AriadaScanEnvelope } from './types.js';

export interface AriadaCliErrorPayload {
    readonly code: string;
    readonly message: string;
    readonly details: unknown;
}
