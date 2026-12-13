// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the type-only re-exports come back from the declaration file and
// the value re-exports are the compiled ones.

export {
  AriadaCliError,
  invokeAriada,
  resolveAriadaCliEntrypoint,
  runTauriAudit,
  spawnProcess,
  type AriadaInvocation,
  type InvokeAriadaOptions,
  type ProcessRequest,
  type ProcessResult,
  type ProcessRunner,
  type TauriAuditOptions,
  type TauriAuditResult,
} from './ariada.js';
export {
  BROWSERS,
  FRONTEND_SOURCES,
  SEVERITIES,
  TauriConfigError,
  isLoopbackHostname,
  loadIntegrationConfig,
  normalizeLoopbackUrl,
  resolveFrontend,
  type BrowserName,
  type DevUrlTarget,
  type FrontendDistTarget,
  type FrontendSource,
  type FrontendTarget,
  type IntegrationConfig,
  type LoadedIntegrationConfig,
  type ResolveFrontendOptions,
  type Severity,
} from './config.js';
export {
  AriadaReportError,
  listFindings,
  parseAriadaCliScan,
  parseAriadaReport,
  summarizeReport,
  type AriadaDivergence,
  type AriadaFinding,
  type AriadaInteraction,
  type AriadaReport,
  type AriadaSystemicIssue,
  type LocatedFinding,
  type ReportSummary,
} from './report.js';
export { serveFrontendDist, type LoopbackStaticServer } from './server.js';
