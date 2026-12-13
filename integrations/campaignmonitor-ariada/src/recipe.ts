// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/recipe.js` and `dist/recipe.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { scanCampaignMonitor } from './runner.js';
import type { CampaignMonitorScanOptions, CampaignMonitorScanResult } from './types.js';

export const CAMPAIGN_MONITOR_ARIADA_RECIPE = {
  schema: 'campaignmonitor-ariada.recipe.v1',
  id: 'S214',
  platform: 'campaign-monitor',
  scanner: {
    package: '@ariada-org/cli',
    export: 'runScan',
    entrypoint: 'root',
    resultSchema: 'https://ariada.org/schemas/cli-scan.v1.json',
  },
  modes: [
    { id: 'published-landing-page', input: 'public-url', surface: 'landing-page' },
    { id: 'published-signup-page', input: 'public-url', surface: 'signup-page' },
    { id: 'campaign-web-view', input: 'public-url', surface: 'campaign-web-view' },
    { id: 'exported-campaign-html', input: 'html-file', surface: 'campaign-html-export' },
  ],
  blockers: {
    inEditor: 'Campaign Monitor exposes no third-party in-editor scan surface.',
    liveHost: 'The user must supply a final anonymously reachable landing, sign-up, or campaign web-view URL.',
    campaignApi: 'Reading campaign HTML through the Campaign Monitor API requires a user-provided API key and campaign identity.',
  },
} as const;

export function scanCampaignMonitorLandingPage(url: string, options?: CampaignMonitorScanOptions): Promise<CampaignMonitorScanResult> {
  return scanCampaignMonitor({ kind: 'hosted-url', surface: 'landing-page', url }, options);
}

export function scanCampaignMonitorSignupPage(url: string, options?: CampaignMonitorScanOptions): Promise<CampaignMonitorScanResult> {
  return scanCampaignMonitor({ kind: 'hosted-url', surface: 'signup-page', url }, options);
}

export function scanCampaignMonitorCampaignWebView(url: string, options?: CampaignMonitorScanOptions): Promise<CampaignMonitorScanResult> {
  return scanCampaignMonitor({ kind: 'hosted-url', surface: 'campaign-web-view', url }, options);
}

export function scanCampaignMonitorHtmlExport(path: string, options?: CampaignMonitorScanOptions): Promise<CampaignMonitorScanResult> {
  return scanCampaignMonitor({ kind: 'exported-html', surface: 'campaign-html-export', path }, options);
}
