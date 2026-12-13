// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const SEVERITIES = ['critical', 'serious', 'moderate', 'minor'] as const;

export type Severity = (typeof SEVERITIES)[number];

export type BrowserName = 'chromium' | 'firefox' | 'webkit';

export type BrowserChannel = 'chrome' | 'chrome-beta' | 'chrome-dev' | 'chrome-canary' | 'msedge' | 'msedge-beta' | 'msedge-dev' | 'msedge-canary';

export interface AriadaFinding {
    readonly id: string;
    readonly scanId: string;
    readonly domain: string;
    readonly ruleId: string;
    readonly severity: Severity;
    readonly element: Readonly<Record<string, unknown>>;
    readonly message: string;
    readonly criterion?: string;
    readonly wcagMapping?: readonly string[];
    readonly regulatoryMapping?: readonly Readonly<Record<string, unknown>>[];
    readonly fingerprint?: string;
    readonly confidence?: number;
}

export interface AriadaReport {
    readonly scanId: string;
    readonly url: string;
    readonly timestamp: number;
    readonly snapshot: Readonly<Record<string, unknown>>;
    readonly findings: Readonly<Record<string, readonly AriadaFinding[]>>;
    readonly conflicts: readonly AriadaFinding[];
    readonly stats: {
        readonly totalViolations: number;
        readonly durationMs: number;
        readonly analyzersRun: readonly string[];
        readonly elementsScanned: number;
    };
}

export interface CliScanEnvelope {
    readonly $schema: 'https://ariada.org/schemas/cli-scan.v1.json';
    readonly url: string;
    readonly scanId: string;
    readonly startedAt: string;
    readonly completedAt: string;
    readonly durationMs: number;
    readonly summary: {
        readonly total: number;
        readonly byImpact: Readonly<Record<Severity, number>>;
    };
    readonly report: AriadaReport;
    readonly exitCode: 0 | 1;
}

export interface LitmusScanOptions {
    readonly browser?: BrowserName;
    readonly browserChannel?: BrowserChannel;
    readonly severityThreshold?: Severity;
    readonly navigationTimeoutMs?: number;
    readonly processTimeoutMs?: number;
}

export interface NormalizedScanOptions {
    readonly browser: BrowserName;
    readonly browserChannel: BrowserChannel | undefined;
    readonly severityThreshold: Severity;
    readonly navigationTimeoutMs: number;
    readonly processTimeoutMs: number;
}

export interface LitmusHtmlDocument {
    readonly html: string;
    readonly label?: string;
}

export interface LitmusHtmlProvider {
    getEmailHtml(reference: string, signal: AbortSignal): Promise<LitmusHtmlDocument>;
}
