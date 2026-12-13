// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const ARIADA_CLI_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';
export const HUBSPOT_SCAN_RESPONSE_SCHEMA = 'https://ariada.org/schemas/hubspot-scan-response.v1.json';
export const ARIADA_IMPACTS = ['critical', 'serious', 'moderate', 'minor'] as const;

export type AriadaImpact = (typeof ARIADA_IMPACTS)[number];
export type AriadaGate = 'pass' | 'fail';
export type AriadaImpactCounts = Readonly<Record<AriadaImpact, number>>;

export interface AriadaFinding {
  readonly ruleId: string;
  readonly severity: AriadaImpact;
  readonly message: string;
  readonly domain?: string;
  readonly selector?: string;
}

export interface AriadaSummary {
  readonly total: number;
  readonly byImpact: AriadaImpactCounts;
}

export interface ParsedAriadaScan {
  readonly schema: typeof ARIADA_CLI_SCHEMA;
  readonly url: string;
  readonly scanId?: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly durationMs: number;
  readonly summary: AriadaSummary;
  readonly findings: readonly AriadaFinding[];
  readonly report: Readonly<Record<string, unknown>>;
  readonly exitCode: 0 | 1;
  readonly gate: AriadaGate;
  readonly raw: Readonly<Record<string, unknown>>;
}

export interface FindingsSummaryOptions {
  readonly maxFindings?: number;
  readonly reportUrl?: string;
}

export interface FindingsSummaryView {
  readonly gate: AriadaGate;
  readonly score: number;
  readonly url: string;
  readonly scanId?: string;
  readonly completedAt: string;
  readonly summary: AriadaSummary;
  readonly topFindings: readonly AriadaFinding[];
  readonly reportUrl?: string;
}

export interface AdaptiveCard {
  readonly $schema: 'http://adaptivecards.io/schemas/adaptive-card.json';
  readonly type: 'AdaptiveCard';
  readonly version: '1.5';
  readonly body: readonly Readonly<Record<string, unknown>>[];
  readonly actions?: readonly Readonly<Record<string, unknown>>[];
}

export interface HubSpotScanResponse extends FindingsSummaryView {
  readonly $schema: typeof HUBSPOT_SCAN_RESPONSE_SCHEMA;
  readonly card: AdaptiveCard;
}
