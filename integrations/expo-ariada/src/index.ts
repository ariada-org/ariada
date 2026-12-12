// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export {
    ARIADA_BROWSERS,
    ARIADA_SEVERITIES,
    normalizeExpoAriadaConfig,
    parseExpoAriadaConfig,
    type AriadaBrowser,
    type AriadaSeverity,
    type ExpoAriadaConfig,
    type ExpoAriadaSource,
    type NormalizedExpoAriadaConfig,
} from './config';
export { default as withExpoAriada } from './plugin';
export {
    ARIADA_SCAN_SCHEMA,
    parseAriadaScanJson,
    type AriadaFinding,
    type AriadaImpactCounts,
    type AriadaScanEnvelope,
} from './ariada-json';
export {
    AriadaInvocationError,
    invokeAriadaCli,
    resolveAriadaExecutable,
    type AriadaExecutable,
    type AriadaInvocationOptions,
    type AriadaInvocationResult,
} from './ariada';
export {
    runProcess,
    type ProcessRequest,
    type ProcessResult,
    type ProcessRunner,
} from './process';
export {
    resolveScanTarget,
    type ResolvedScanTarget,
} from './target';
export {
    scanExpoWeb,
    type ScanExpoWebDependencies,
    type ScanExpoWebOptions,
    type ScanExpoWebResult,
} from './scan';
