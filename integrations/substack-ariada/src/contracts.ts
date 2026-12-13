// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/contracts.js` and `dist/contracts.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const CLI_SCAN_V1_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';
export const ARIADA_SEVERITIES = [
    'critical',
    'serious',
    'moderate',
    'minor'
] as const;
export type AriadaSeverity = (typeof ARIADA_SEVERITIES)[number];
export type AriadaBrowser = 'chromium' | 'firefox' | 'webkit';
export type SubstackTargetKind = 'publication' | 'post' | 'archive';
export interface SubstackTarget {
    readonly url: string;
    readonly hostname: string;
    readonly kind: SubstackTargetKind;
    readonly customDomain: boolean;
}
export interface NormalizedFinding {
    readonly group: string;
    readonly ruleId: string;
    readonly severity: AriadaSeverity;
    readonly message: string;
    readonly selector?: string;
}
export interface CliScanV1Artifact {
    readonly $schema: typeof CLI_SCAN_V1_SCHEMA;
    readonly url: string;
    readonly scanId: string;
    readonly startedAt: string;
    readonly completedAt: string;
    readonly durationMs: number;
    readonly summary: {
        readonly total: number;
        readonly byImpact: Readonly<Record<AriadaSeverity, number>>;
    };
    readonly report: Readonly<Record<string, unknown>>;
    readonly exitCode: 0 | 1;
}
export interface ParsedCliScanV1 {
    readonly artifact: CliScanV1Artifact;
    readonly findings: readonly NormalizedFinding[];
    readonly raw: Readonly<Record<string, unknown>>;
}
export interface AriadaCommand {
    readonly executable: string;
    readonly prefixArgs: readonly string[];
}
export interface ProcessRequest {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly shell: false;
    readonly timeoutMs: number;
    readonly maxOutputBytes: number;
}
export interface ProcessResult {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
}
export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;
export interface SubstackScanOptions {
    readonly outputDirectory?: string;
    readonly browser?: AriadaBrowser;
    readonly severityThreshold?: AriadaSeverity;
    readonly timeoutMs?: number;
    readonly allowCustomDomain?: boolean;
}
export interface SubstackScanResult extends ParsedCliScanV1 {
    readonly target: SubstackTarget;
    readonly artifactPath: string;
    readonly stdout: string;
    readonly stderr: string;
}
