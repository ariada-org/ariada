// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export {
  CAMPAIGN_MONITOR_ARIADA_RECIPE,
  scanCampaignMonitorCampaignWebView,
  scanCampaignMonitorHtmlExport,
  scanCampaignMonitorLandingPage,
  scanCampaignMonitorSignupPage,
} from './recipe.js';
export { scanCampaignMonitor } from './runner.js';
export { parseCliScanV1 } from './result.js';
export { CampaignMonitorAriadaError, type CampaignMonitorAriadaErrorCode } from './errors.js';
export {
  ARIADA_CLI_SCAN_SCHEMA,
  ARIADA_SEVERITIES,
  type AriadaFinding,
  type AriadaImpactCounts,
  type AriadaReport,
  type AriadaScanExitCode,
  type AriadaSeverity,
  type CampaignMonitorHostedSurface,
  type CampaignMonitorScanOptions,
  type CampaignMonitorScanResult,
  type CampaignMonitorScanSource,
  type CliScanV1,
} from './types.js';
