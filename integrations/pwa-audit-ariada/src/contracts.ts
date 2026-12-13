// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/contracts.js` and `dist/contracts.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

export const ARIADA_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';

export const DEFAULT_REQUIRED_ICON_SIZES = [
    '192x192',
    '512x512'
] as const;

export type AuditMode = 'gate' | 'report';
export type AuditConclusion = 'passed' | 'failed' | 'error';
export type AriadaBrowser = 'chromium' | 'firefox' | 'webkit';
export type AriadaSeverity = 'minor' | 'moderate' | 'serious' | 'critical';
export type PageTarget = 'rendered-shell' | 'offline-fallback';

export interface ManifestFinding {
    readonly code: string;
    readonly path: string;
    readonly severity: 'error';
    readonly message: string;
}

export interface ManifestAuditReport {
    readonly path: string;
    readonly isValid: boolean;
    readonly requiredIconSizes: readonly string[];
    readonly findings: readonly ManifestFinding[];
}

export interface AriadaFinding {
    readonly group: string;
    readonly ruleId: string;
    readonly severity: AriadaSeverity;
    readonly message: string;
    readonly selector?: string;
}

export interface ValidatedAriadaArtifact {
    readonly schema: typeof ARIADA_SCAN_SCHEMA;
    readonly url: string;
    readonly exitCode: 0 | 1;
    readonly total: number;
    readonly byImpact: Readonly<Record<AriadaSeverity, number>>;
    readonly report: Readonly<Record<string, unknown>>;
    readonly raw: Readonly<Record<string, unknown>>;
}

export interface AriadaScanRequest {
    readonly target: PageTarget;
    readonly url: string;
    readonly outputDirectory: string;
    readonly browser: AriadaBrowser;
    readonly severityThreshold: AriadaSeverity;
    readonly timeoutMs: number;
}

export interface AriadaScanResult {
    readonly artifact: ValidatedAriadaArtifact;
    readonly findings: readonly AriadaFinding[];
}

export interface PageScanReport {
    readonly target: PageTarget;
    readonly url: string;
    readonly status: 'completed' | 'error';
    readonly artifactPath: string;
    readonly cliExitCode: 0 | 1 | null;
    readonly cliPolicyFailed: boolean | null;
    readonly policyFailed: boolean | null;
    readonly findingCount: number | null;
    readonly findings: readonly AriadaFinding[];
    readonly artifact: Readonly<Record<string, unknown>> | null;
    readonly error?: string;
}

export interface PwaAuditOptions {
    readonly manifestPath: string;
    readonly renderedShellUrl: string;
    readonly offlineFallbackUrl: string;
    readonly outputDirectory: string;
    readonly mode: AuditMode;
    readonly requiredIconSizes: readonly string[];
    readonly browser: AriadaBrowser;
    readonly severityThreshold: AriadaSeverity;
    readonly timeoutMs: number;
}

export interface PwaAuditReport {
    readonly schemaVersion: '1.0';
    readonly mode: AuditMode;
    readonly conclusion: AuditConclusion;
    readonly manifest: ManifestAuditReport;
    readonly scans: readonly PageScanReport[];
    readonly summary: {
        readonly manifestFindingCount: number;
        readonly domFindingCount: number;
        readonly failedScanCount: number;
        readonly infrastructureErrorCount: number;
    };
}

export interface ProcessRequest {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
}

export interface ProcessResult {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

export interface AriadaCommand {
    readonly executable: string;
    readonly prefixArgs: readonly string[];
}

export type PageScanner = (request: AriadaScanRequest) => Promise<AriadaScanResult>;
