// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/recipe.js` and `dist/recipe.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { scanMailerLiteExport, scanMailerLiteUrl } from './integration.js';
import type { CliScanEnvelope, MailerLiteScanOptions } from './types.js';

export const MAILERLITE_ARIADA_RECIPE = {
  schema: 'mailerlite-ariada.recipe.v1',
  id: 'S215',
  platform: 'mailerlite',
  scanner: {
    package: '@ariada-org/cli',
    entrypoints: ['@ariada-org/cli/scanner', '@ariada-org/cli'],
    export: 'runScan',
    report: 'cli-scan.v1',
  },
  modes: [
    { id: 'published-landing-page', input: 'public-url', surface: 'landing-page' },
    { id: 'campaign-web-view', input: 'public-url', surface: 'email-web-view' },
    { id: 'exported-campaign-html', input: 'html-file', surface: 'email-export' },
  ],
  blockers: {
    inEditor: 'MailerLite exposes no third-party in-editor scanner boundary.',
    liveHost: 'The founder/user must supply an anonymously reachable published URL.',
    campaignApi: 'Campaign read requires the founder/user MailerLite API token and campaign access.',
  },
  patentBinding: 'none',
} as const;

export function scanMailerLiteLandingPage(url: string, options?: MailerLiteScanOptions): Promise<CliScanEnvelope> {
  return scanMailerLiteUrl(url, options);
}

export function scanMailerLiteCampaignWebView(url: string, options?: MailerLiteScanOptions): Promise<CliScanEnvelope> {
  return scanMailerLiteUrl(url, options);
}

export function scanMailerLiteCampaignExport(path: string, options?: MailerLiteScanOptions): Promise<CliScanEnvelope> {
  return scanMailerLiteExport(path, options);
}
