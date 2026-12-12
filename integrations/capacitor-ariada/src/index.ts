// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { ARIADA_SCAN_SCHEMA, flattenAriadaFindings, parseAriadaJson, type AriadaFinding, type AriadaReport, type AriadaScanEnvelope, type AriadaSeverity } from './ariada-json.js';
export { loadCapacitorConfig, resolveCapacitorTarget, type ParsedCapacitorConfig, type ResolveCapacitorTargetOptions, type ResolvedCapacitorTarget } from './config.js';
export { AriadaInvocationError, CapacitorAriadaError, type CapacitorAriadaErrorCode } from './errors.js';
export { runProcess, type ProcessRequest, type ProcessResult, type ProcessRunner } from './process.js';
export { scanCapacitor, type CapacitorAriadaScanOptions, type CapacitorAriadaScanResult } from './scan.js';
