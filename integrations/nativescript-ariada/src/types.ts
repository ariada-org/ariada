// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const WEBVIEW_ONLY_SCOPE: string =
  "Ariada covers only rendered HTML loaded into the configured NativeScript WebView; " +
  "it does not cover NativeScript native widgets or the full native app.";

export type AriadaSeverity = "critical" | "serious" | "moderate" | "minor";

export type AriadaBrowser = "chromium" | "firefox" | "webkit";

export interface AriadaImpactCounts {
  readonly critical: number;
  readonly serious: number;
  readonly moderate: number;
  readonly minor: number;
}

export interface AriadaElementRef {
  readonly selector: string;
  readonly backendNodeId?: number;
  readonly role?: string;
  readonly name?: string;
}

export interface AriadaRegulatoryRef {
  readonly framework: "WCAG" | "EN 301 549" | "ADA" | "EAA" | "GDPR" | "Section 508";
  readonly code: string;
}

export interface AriadaFinding {
  readonly id: string;
  readonly scanId: string;
  readonly domain: string;
  readonly ruleId: string;
  readonly severity: AriadaSeverity;
  readonly element: AriadaElementRef;
  readonly message: string;
  readonly criterion?: string;
  readonly wcagMapping?: readonly string[];
  readonly regulatoryMapping?: readonly AriadaRegulatoryRef[];
  readonly fingerprint?: string;
  readonly confidence?: number;
}

export interface AriadaReportStats {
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
  readonly findings: Readonly<Record<string, readonly AriadaFinding[]>> | readonly AriadaFinding[];
  readonly conflicts: readonly AriadaFinding[];
  readonly stats: AriadaReportStats;
}

export interface AriadaScanEnvelope {
  readonly $schema: "https://ariada.org/schemas/cli-scan.v1.json";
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
  readonly exitCode: 0 | 1;
}

export type WebViewHtmlSource = {
  readonly type: "file";
  readonly path: string;
  readonly rootDirectory?: string;
} | {
  readonly type: "inline";
  readonly html: string;
  readonly assetsRoot?: string;
} | {
  readonly type: "url";
  readonly url: string;
};

export interface AriadaCommand {
  readonly command: string;
  readonly prefixArgs?: readonly string[];
}

export interface AriadaOptions {
  readonly browser?: AriadaBrowser;
  readonly severityThreshold?: AriadaSeverity;
  readonly timeoutMs?: number;
  readonly maxOutputBytes?: number;
}

export interface ProcessRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
  readonly env?: NodeJS.ProcessEnv;
}

export interface ProcessResult {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ProcessRunner {
  run(request: ProcessRequest): Promise<ProcessResult>;
}

export interface NativeScriptAriadaOptions {
  readonly source: WebViewHtmlSource;
  readonly ariada?: AriadaOptions;
  readonly cwd?: string;
  readonly outputDirectory?: string;
  readonly command?: AriadaCommand;
  readonly processRunner?: ProcessRunner;
}

export interface NativeScriptAriadaResult {
  readonly scope: typeof WEBVIEW_ONLY_SCOPE;
  readonly targetUrl: string;
  readonly findings: readonly AriadaFinding[];
  readonly envelope: AriadaScanEnvelope;
  readonly process: ProcessResult;
  readonly artifactPath?: string;
}
