// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/contracts.js` and `dist/contracts.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

export const ARIADA_SCAN_SCHEMA = "https://ariada.org/schemas/cli-scan.v1.json";
export const SEVERITIES = ["critical", "serious", "moderate", "minor"] as const;
export const BROWSERS = ["chromium", "firefox", "webkit"] as const;
export const MODES = ["gate", "report"] as const;

export type Severity = (typeof SEVERITIES)[number];
export type Browser = (typeof BROWSERS)[number];
export type ScanMode = (typeof MODES)[number];
export type AriadaExitCode = 0 | 1;

export interface ProcessInvocation {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ProcessRunner {
  run(invocation: ProcessInvocation): Promise<ProcessResult>;
}

export interface IonicAriadaConfig {
  readonly mode?: ScanMode | undefined;
  readonly projectRoot?: string | undefined;
  readonly url?: string | undefined;
  readonly buildDir?: string | undefined;
  readonly capacitorConfig?: string | undefined;
  readonly outputDir?: string | undefined;
  readonly browser?: Browser | undefined;
  readonly severityThreshold?: Severity | undefined;
  readonly timeoutMs?: number | undefined;
  readonly port?: number | undefined;
}

export interface RunIonicAriadaOptions extends IonicAriadaConfig {
  readonly runner?: ProcessRunner | undefined;
  readonly ariadaBinPath?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

export type ResolvedIonicTarget = {
  readonly kind: "url";
  readonly source: "explicit-url";
  readonly projectRoot: string;
  readonly url: string;
} | {
  readonly kind: "build";
  readonly source: "explicit-build-dir" | "capacitor-webdir" | "conventional";
  readonly projectRoot: string;
  readonly buildDir: string;
};

export interface AriadaElement {
  readonly selector: string;
  readonly backendNodeId: number | undefined;
  readonly role: string | undefined;
  readonly name: string | undefined;
}

export interface AriadaRegulatoryReference {
  readonly framework: "WCAG" | "EN 301 549" | "ADA" | "EAA" | "GDPR" | "Section 508";
  readonly code: string;
}

export interface AriadaFinding {
  readonly id: string;
  readonly scanId: string;
  readonly domain: string;
  readonly ruleId: string;
  readonly severity: Severity;
  readonly element: AriadaElement;
  readonly message: string;
  readonly criterion: string | undefined;
  readonly wcagMapping: readonly string[] | undefined;
  readonly regulatoryMapping: readonly AriadaRegulatoryReference[] | undefined;
  readonly fingerprint: string | undefined;
  readonly confidence: number | undefined;
}

export interface AriadaImpactCounts {
  readonly critical: number;
  readonly serious: number;
  readonly moderate: number;
  readonly minor: number;
}

export interface AriadaSummary {
  readonly total: number;
  readonly byImpact: AriadaImpactCounts;
}

export interface AriadaScanEnvelope {
  readonly $schema: typeof ARIADA_SCAN_SCHEMA;
  readonly url: string;
  readonly scanId: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly durationMs: number;
  readonly summary: AriadaSummary;
  readonly report: Readonly<Record<string, unknown>>;
  readonly findings: readonly AriadaFinding[];
  readonly exitCode: AriadaExitCode;
}

export interface IonicAriadaResult {
  readonly mode: ScanMode;
  readonly target: ResolvedIonicTarget;
  readonly scanUrl: string;
  readonly reportPath: string;
  readonly ariadaExitCode: AriadaExitCode;
  readonly gatePassed: boolean;
  readonly summary: AriadaSummary;
  readonly findings: readonly AriadaFinding[];
  readonly stdout: string;
  readonly stderr: string;
}
