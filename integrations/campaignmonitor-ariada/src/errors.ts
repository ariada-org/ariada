// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/errors.js` and `dist/errors.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type CampaignMonitorAriadaErrorCode = 'INVALID_INPUT' | 'EXPORT_SERVER_FAILED' | 'SCANNER_FAILED' | 'SCAN_ARTIFACT_INVALID';

export class CampaignMonitorAriadaError extends Error {
  readonly code: CampaignMonitorAriadaErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: CampaignMonitorAriadaErrorCode, message: string, details: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.name = 'CampaignMonitorAriadaError';
    this.code = code;
    this.details = details;
  }
}
