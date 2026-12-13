// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { DEFAULT_CONFIG_FILE, loadCordovaAriadaConfig, parseCordovaAriadaConfig, readCordovaContentEntry, resolveCordovaSettings, resolveInsideProject, resolveReportOutput, resolveWwwOutput } from './config.js';
export { AriadaGateError, AriadaProcessError, CordovaAriadaError } from './errors.js';
export { runCordovaHook, type CordovaHookContext, type CordovaHookOptions } from './hook.js';
export { scanCordovaBundle } from './integration.js';
export { processRequest, resolveInstalledAriadaInvocation, spawnProcess } from './process.js';
export { countBySeverity, flattenAriadaFindings, parseAriadaReport, readAriadaReport } from './report.js';
export { serveCordovaBundle, type CordovaBundleServer } from './server.js';
export { BROWSERS, MODES, SEVERITIES, type AriadaFinding, type AriadaInteraction, type AriadaInvocation, type AriadaMultiDomainReport, type Browser, type CordovaAriadaConfig, type CordovaScanResult, type ProcessRequest, type ProcessResult, type ProcessRunner, type ResolvedCordovaAriadaConfig, type ScanCordovaOptions, type ScanMode, type Severity } from './types.js';
