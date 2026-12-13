// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const ARIADA_CLI_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';
export const ARIADA_SEVERITIES = ['critical', 'serious', 'moderate', 'minor'] as const;

export type AriadaSeverity = (typeof ARIADA_SEVERITIES)[number];
export type AriadaScanExitCode = 0 | 1;
export type CampaignMonitorHostedSurface = 'landing-page' | 'signup-page' | 'campaign-web-view';

export interface AriadaImpactCounts {
  readonly critical: number;
  readonly serious: number;
  readonly moderate: number;
  readonly minor: number;
}

export interface AriadaFinding {
  readonly [key: string]: unknown;
  readonly ruleId: string;
  readonly severity: AriadaSeverity;
  readonly message: string;
}

export interface AriadaReport {
  readonly [key: string]: unknown;
  readonly scanId?: string;
  readonly url?: string;
  readonly findings?: readonly AriadaFinding[] | Readonly<Record<string, readonly AriadaFinding[]>>;
}

export interface CliScanV1 {
  readonly $schema: typeof ARIADA_CLI_SCAN_SCHEMA;
  readonly url: string;
  readonly scanId: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly durationMs: number;
  readonly summary: {
    readonly total: number;
    readonly byImpact: AriadaImpactCounts;
  };
  readonly report: AriadaReport;
  readonly exitCode: AriadaScanExitCode;
}

export type CampaignMonitorScanSource = {
  readonly kind: 'hosted-url';
  readonly surface: CampaignMonitorHostedSurface;
  readonly url: string;
} | {
  readonly kind: 'exported-html';
  readonly surface: 'campaign-html-export';
  readonly path: string;
};

export interface CampaignMonitorScanOptions {
  readonly outputDirectory?: string;
  readonly browser?: 'chromium' | 'firefox' | 'webkit';
  readonly severityThreshold?: AriadaSeverity;
  readonly timeoutMs?: number;
}

export interface CampaignMonitorScanResult {
  readonly source: CampaignMonitorScanSource;
  readonly targetUrl: string;
  readonly artifactPath: string;
  readonly invocation: {
    readonly exitCode: AriadaScanExitCode;
    readonly stdout: string;
    readonly stderr: string;
  };
  readonly scan: CliScanV1;
}
