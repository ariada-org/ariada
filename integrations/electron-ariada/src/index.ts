// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { AriadaGateError, AriadaProcessError, ElectronAriadaError, type ElectronAriadaErrorCode } from './errors.js';
export {
  parseElectronAriadaConfig,
  resolveElectronSettings,
  type ElectronAriadaFileConfig,
  type ResolvedElectronSettings,
} from './config.js';
export { scanElectronRenderer } from './integration.js';
export {
  ARIADA_SCAN_SCHEMA,
  flattenAriadaFindings,
  parseAriadaScanJson,
  readAriadaScanJson,
  type AriadaFinding,
  type AriadaReport,
  type AriadaScanEnvelope,
  type AriadaSeverity,
} from './report.js';
export { serveRendererOutput, type RendererServer } from './server.js';
export {
  type AriadaBrowser,
  type AriadaInvocation,
  type ElectronScanResult,
  type ProcessRequest,
  type ProcessResult,
  type ProcessRunner,
  type ScanElectronRendererOptions,
  type ScanMode,
} from './types.js';
