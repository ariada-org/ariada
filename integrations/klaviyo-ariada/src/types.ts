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

export interface AriadaFinding {
  readonly ruleId: string;
  readonly severity: AriadaSeverity;
  readonly message: string;
  readonly [key: string]: unknown;
}

export interface AriadaImpactCounts {
  readonly critical: number;
  readonly serious: number;
  readonly moderate: number;
  readonly minor: number;
}

export interface AriadaReport {
  readonly scanId?: string;
  readonly url?: string;
  readonly findings?: readonly AriadaFinding[] | Readonly<Record<string, readonly AriadaFinding[]>>;
  readonly [key: string]: unknown;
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

export type KlaviyoHostedSurface = 'landing-page' | 'signup-form' | 'email-web-view';

export type KlaviyoScanSource = {
  readonly kind: 'hosted-url';
  readonly surface: KlaviyoHostedSurface;
  readonly url: string;
} | {
  readonly kind: 'exported-html';
  readonly surface: 'email-template-export';
  readonly path: string;
};

export interface ScannerRuntimeOptions {
  /** Override used by deterministic boundary tests and explicit scanner pinning. */
  readonly entrypoint?: string;
  /** Additional child-process environment values. Undefined removes a value. */
  readonly environment?: Readonly<Record<string, string | undefined>>;
}

export interface KlaviyoScanOptions {
  readonly outputDirectory?: string;
  readonly browser?: 'chromium' | 'firefox' | 'webkit';
  readonly severityThreshold?: AriadaSeverity;
  readonly timeoutMs?: number;
  readonly runtime?: ScannerRuntimeOptions;
}

export interface AriadaProcessResult {
  readonly command: string;
  readonly argv: readonly string[];
  readonly exitCode: AriadaScanExitCode;
  readonly stdout: string;
  readonly stderr: string;
}

export interface KlaviyoScanResult {
  readonly source: KlaviyoScanSource;
  readonly targetUrl: string;
  readonly artifactPath: string;
  readonly process: AriadaProcessResult;
  readonly scan: CliScanV1;
}
