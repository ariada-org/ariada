// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const ARIADA_SEVERITIES = ['minor', 'moderate', 'serious', 'critical'] as const;
export type AriadaSeverity = (typeof ARIADA_SEVERITIES)[number];
export const ARIADA_BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
export type AriadaBrowser = (typeof ARIADA_BROWSERS)[number];
export const GATE_MODES = ['gate', 'report-only'] as const;
export type GateMode = (typeof GATE_MODES)[number];
export const RUN_PHASES = ['build', 'pre-deploy', 'post-deploy', 'scheduled', 'manual'] as const;
export type RunPhase = (typeof RUN_PHASES)[number];

export interface ProcessRequest {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly timeoutMs: number;
    readonly maxOutputBytes: number;
}

export interface ProcessResult {
    readonly exitCode: number;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
    readonly timedOut: boolean;
    readonly outputLimitExceeded: boolean;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

export type ScanTarget = {
    readonly kind: 'url';
    readonly url: string;
    readonly source: string;
} | {
    readonly kind: 'build-output';
    readonly directory: string;
    readonly source: string;
};

export interface LocalTargetServer {
    readonly url: string;
    close(): Promise<void>;
}

export interface AriadaImpactCounts {
    readonly minor: number;
    readonly moderate: number;
    readonly serious: number;
    readonly critical: number;
}

export interface AriadaScanSummary {
    readonly total: number;
    readonly byImpact: AriadaImpactCounts;
}

export interface AriadaScanEnvelope {
    readonly $schema: string;
    readonly url: string;
    readonly scanId: string | undefined;
    readonly startedAt: string;
    readonly completedAt: string;
    readonly durationMs: number;
    readonly summary: AriadaScanSummary;
    readonly report: Record<string, unknown>;
    readonly exitCode: 0 | 1;
}

export interface ExitCodeMapping {
    readonly clean: number;
    readonly violations: number;
    readonly error: number;
}

export interface RenderScanOptions {
    readonly targetUrl?: string;
    readonly buildOutput?: string;
    readonly outputDir?: string;
    readonly mode: GateMode;
    readonly phase: RunPhase;
    readonly severityThreshold: AriadaSeverity;
    readonly browser: AriadaBrowser;
    readonly timeoutMs: number;
    readonly exitCodeMapping?: ExitCodeMapping;
    readonly cwd?: string;
    readonly env?: NodeJS.ProcessEnv;
}

export interface RenderScanReport {
    readonly schemaVersion: 1;
    readonly integration: 'render-ariada';
    readonly phase: RunPhase;
    readonly mode: GateMode;
    readonly status: 'clean' | 'violations';
    readonly target: ScanTarget;
    readonly executedUrl: string;
    readonly severityThreshold: AriadaSeverity;
    readonly browser: AriadaBrowser;
    readonly ariadaExitCode: 0 | 1;
    readonly wrapperExitCode: number;
    readonly summary: AriadaScanSummary;
    readonly ariadaReportFile: string;
    readonly wrapperReportFile: string;
}

export interface RenderScanResult {
    readonly report: RenderScanReport;
    readonly scan: AriadaScanEnvelope;
}
