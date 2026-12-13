// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { LitmusAriadaError, type LitmusAriadaErrorCode } from './errors.js';
export { parseCliScan, parseCliScanText, readCliScan, CLI_SCAN_SCHEMA } from './report.js';
export { MAX_EMAIL_HTML_BYTES, validateEmailHtml, withEmailHtmlServer } from './server.js';
export { createLitmusScanner, normalizeScanOptions, scanLitmusFile, scanLitmusHtml, scanWithLitmusProvider, type LitmusScanner, type ScannerRunner, } from './scanner.js';
export { buildScannerProcessRequest, invokeAriadaScanner, spawnProcess } from './process.js';
export type { AriadaFinding, AriadaReport, BrowserChannel, BrowserName, CliScanEnvelope, LitmusHtmlDocument, LitmusHtmlProvider, LitmusScanOptions, Severity, } from './types.js';
