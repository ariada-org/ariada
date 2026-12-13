// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { AriadaArtifactError, AriadaInvocationError, resolveInstalledAriadaCommand, scanPageWithAriada, spawnProcess, validateAriadaArtifact } from './ariada.js';
export { exitCodeForReport, REPORT_FILE_NAME, runPwaAudit } from './audit.js';
export { ConfigError, loadConfig, parseConfig } from './config.js';
export { ARIADA_SCAN_SCHEMA, DEFAULT_REQUIRED_ICON_SIZES } from './contracts.js';
export type { AriadaBrowser, AriadaCommand, AriadaFinding, AriadaScanRequest, AriadaScanResult, AriadaSeverity, AuditConclusion, AuditMode, ManifestAuditReport, ManifestFinding, PageScanReport, PageScanner, PageTarget, ProcessRequest, ProcessResult, ProcessRunner, PwaAuditOptions, PwaAuditReport, ValidatedAriadaArtifact } from './contracts.js';
export { auditManifestFile, auditManifestText, auditManifestValue } from './manifest.js';
