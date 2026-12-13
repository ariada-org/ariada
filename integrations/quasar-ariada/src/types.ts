// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type AriadaMode = 'gate' | 'report';
export type QuasarMode = 'auto' | 'spa' | 'pwa' | 'ssr' | 'dist';
export type AriadaBrowser = 'chromium' | 'firefox' | 'webkit';
export type AriadaSeverity = 'minor' | 'moderate' | 'serious' | 'critical';
export interface QuasarAriadaConfig {
    url?: string;
    outputDir?: string;
    quasarMode?: QuasarMode;
    reportDir?: string;
    mode?: AriadaMode;
    severityThreshold?: AriadaSeverity;
    browser?: AriadaBrowser;
    timeoutMs?: number;
}
export interface AriadaCliLocator {
    command: string;
    prefixArgs?: readonly string[];
}
export interface AriadaInvocation {
    command: string;
    args: readonly string[];
    cwd: string;
    timeoutMs: number;
}
export interface AriadaInvocationResult {
    exitCode: number;
    stdout: string;
    stderr: string;
}
export type AriadaRunner = (invocation: AriadaInvocation) => Promise<AriadaInvocationResult>;
export interface QuasarAriadaOptions extends Omit<QuasarAriadaConfig, 'url'> {
    projectRoot?: string;
    url?: string | URL;
    configFile?: string | false;
    cli?: AriadaCliLocator;
    runner?: AriadaRunner;
}
export interface RegulatoryReference {
    framework: 'WCAG' | 'EN 301 549' | 'ADA' | 'EAA' | 'GDPR' | 'Section 508';
    code: string;
}
export interface ElementReference {
    backendNodeId?: number;
    selector: string;
    role?: string;
    name?: string;
}
export interface AriadaFinding {
    id: string;
    scanId: string;
    domain: string;
    ruleId: string;
    severity: AriadaSeverity;
    element: ElementReference;
    message: string;
    criterion?: string;
    wcagMapping?: string[];
    regulatoryMapping?: RegulatoryReference[];
    fingerprint?: string;
    confidence?: number;
}
export interface AriadaCliReport {
    $schema: 'https://ariada.org/schemas/cli-scan.v1.json';
    url: string;
    scanId: string;
    startedAt: string;
    completedAt: string;
    durationMs: number;
    summary: {
        total: number;
        byImpact: Record<AriadaSeverity, number>;
    };
    report: {
        scanId: string;
        url: string;
        timestamp: number;
        snapshot: Record<string, unknown>;
        findings: Record<string, AriadaFinding[]>;
        conflicts: Array<AriadaFinding & {
            conflictingDomains: string[];
            participants: ElementReference[];
            remediation?: string;
        }>;
        stats: {
            totalViolations: number;
            durationMs: number;
            analyzersRun: string[];
            elementsScanned: number;
        };
    };
    exitCode: 0 | 1;
}
export interface QuasarAriadaResult {
    mode: AriadaMode;
    passed: boolean;
    findingCount: number;
    url: string;
    outputDir?: string;
    reportDir: string;
    reportPath: string;
    cliExitCode: 0 | 1;
    stdout: string;
    stderr: string;
    report: AriadaCliReport;
    invocation: AriadaInvocation;
}
