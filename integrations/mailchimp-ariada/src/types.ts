// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.

export const CLI_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json' as const;
export const SEVERITIES = ['critical', 'serious', 'moderate', 'minor'] as const;

export type Severity = (typeof SEVERITIES)[number];
export type BrowserName = 'chromium' | 'firefox' | 'webkit';

export interface AriadaElementRef {
    readonly selector: string;
    readonly backendNodeId?: number;
    readonly role?: string;
    readonly name?: string;
}

export interface AriadaRegulatoryRef {
    readonly framework: 'WCAG' | 'EN 301 549' | 'ADA' | 'EAA' | 'GDPR' | 'Section 508';
    readonly code: string;
}

export interface AriadaFinding {
    readonly id: string;
    readonly scanId: string;
    readonly domain: string;
    readonly ruleId: string;
    readonly severity: Severity;
    readonly element: AriadaElementRef;
    readonly message: string;
    readonly criterion?: string;
    readonly wcagMapping?: readonly string[];
    readonly regulatoryMapping?: readonly AriadaRegulatoryRef[];
    readonly fingerprint?: string;
    readonly confidence?: number;
}

export interface AriadaConflictFinding extends AriadaFinding {
    readonly conflictingDomains: readonly string[];
    readonly participants: readonly AriadaElementRef[];
    readonly remediation?: string;
}

export interface AriadaScanStats {
    readonly totalViolations: number;
    readonly durationMs: number;
    readonly analyzersRun: readonly string[];
    readonly elementsScanned: number;
}

export interface AriadaReport {
    readonly scanId: string;
    readonly url: string;
    readonly timestamp: number;
    readonly snapshot: Readonly<Record<string, unknown>>;
    readonly findings: Readonly<Record<string, readonly AriadaFinding[]>>;
    readonly conflicts: readonly AriadaConflictFinding[];
    readonly stats: AriadaScanStats;
}

export interface CliScanSummary {
    readonly total: number;
    readonly byImpact: Readonly<Record<Severity, number>>;
}

export interface CliScanEnvelope {
    readonly $schema: typeof CLI_SCAN_SCHEMA;
    readonly url: string;
    readonly scanId: string;
    readonly startedAt: string;
    readonly completedAt: string;
    readonly durationMs: number;
    readonly summary: CliScanSummary;
    readonly report: AriadaReport;
    readonly exitCode: 0 | 1;
}

export interface MailchimpScanOptions {
    readonly browser?: BrowserName;
    readonly severityThreshold?: Severity;
    readonly navigationTimeoutMs?: number;
    readonly processTimeoutMs?: number;
}

export interface NormalizedScanOptions {
    readonly browser: BrowserName;
    readonly severityThreshold: Severity;
    readonly navigationTimeoutMs: number;
    readonly processTimeoutMs: number;
}

export interface ScannerRunRequest extends NormalizedScanOptions {
    readonly targetUrl: string;
    readonly allowLoopback: boolean;
}

export type ScannerRunner = (request: ScannerRunRequest) => Promise<CliScanEnvelope>;
