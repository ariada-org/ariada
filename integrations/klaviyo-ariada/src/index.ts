// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { KlaviyoAriadaError, type KlaviyoAriadaErrorCode } from './errors.js';
export { parseCliScanV1 } from './result.js';
export { scanKlaviyo } from './runner.js';
export { KLAVIYO_ARIADA_RECIPE, scanKlaviyoEmailWebView, scanKlaviyoLandingPage, scanKlaviyoSignupForm, scanKlaviyoTemplateExport } from './recipe.js';
export { ARIADA_CLI_SCAN_SCHEMA, ARIADA_SEVERITIES, type AriadaFinding, type AriadaImpactCounts, type AriadaProcessResult, type AriadaReport, type AriadaScanExitCode, type AriadaSeverity, type CliScanV1, type KlaviyoHostedSurface, type KlaviyoScanOptions, type KlaviyoScanResult, type KlaviyoScanSource, type ScannerRuntimeOptions } from './types.js';
