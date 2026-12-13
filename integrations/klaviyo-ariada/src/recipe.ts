// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/recipe.js` and `dist/recipe.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { scanKlaviyo } from './runner.js';
import type { KlaviyoScanOptions, KlaviyoScanResult } from './types.js';

export const KLAVIYO_ARIADA_RECIPE = {
  schema: 'klaviyo-ariada.recipe.v1',
  id: 'S208',
  platform: 'klaviyo',
  scanner: '@ariada-org/cli:ariada scan',
  modes: [
    { id: 'published-landing-page', input: 'public-url', surface: 'landing-page' },
    { id: 'published-signup-form', input: 'public-url', surface: 'signup-form' },
    { id: 'hosted-email-web-view', input: 'public-url', surface: 'email-web-view' },
    { id: 'exported-email-template', input: 'html-file', surface: 'email-template-export' },
  ],
  blockers: {
    inEditor: 'Klaviyo exposes no third-party in-editor scan surface.',
    liveHost: 'A published, anonymously reachable Klaviyo-hosted URL must be supplied by the user.',
    templateApi: 'Reading template HTML through the Klaviyo Template API requires the user account private API key.',
  },
} as const;

export function scanKlaviyoLandingPage(url: string, options?: KlaviyoScanOptions): Promise<KlaviyoScanResult> {
  return scanKlaviyo({ kind: 'hosted-url', surface: 'landing-page', url }, options);
}

export function scanKlaviyoSignupForm(url: string, options?: KlaviyoScanOptions): Promise<KlaviyoScanResult> {
  return scanKlaviyo({ kind: 'hosted-url', surface: 'signup-form', url }, options);
}

export function scanKlaviyoEmailWebView(url: string, options?: KlaviyoScanOptions): Promise<KlaviyoScanResult> {
  return scanKlaviyo({ kind: 'hosted-url', surface: 'email-web-view', url }, options);
}

export function scanKlaviyoTemplateExport(path: string, options?: KlaviyoScanOptions): Promise<KlaviyoScanResult> {
  return scanKlaviyo({ kind: 'exported-html', surface: 'email-template-export', path }, options);
}
