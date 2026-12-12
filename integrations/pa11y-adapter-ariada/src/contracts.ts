// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/contracts.js` and `dist/contracts.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type ReporterName = 'cli' | 'json' | 'csv';
export type Pa11yIssueType = 'error' | 'warning' | 'notice';
export type Pa11yIssueTypeCode = 1 | 2 | 3;
export type Pa11yLevel = Pa11yIssueType;
export type AriadaBrowser = 'chromium' | 'firefox' | 'webkit';
export type AriadaSeverity = 'critical' | 'serious' | 'moderate' | 'minor';
export type CliMode = 'run' | 'help' | 'version';
export interface Pa11yIssue {
    code: string;
    type: Pa11yIssueType;
    typeCode: Pa11yIssueTypeCode;
    message: string;
    context: string;
    selector: string;
    runnerExtras?: Readonly<Record<string, unknown>>;
}
export interface PageResult {
    pageUrl: string;
    issues: readonly Pa11yIssue[];
}
export interface AriadaScanOptions {
    browser: AriadaBrowser;
    timeoutMs: number;
    severityThreshold: AriadaSeverity;
}
export interface ScanJob {
    url: string;
    scan: AriadaScanOptions;
    includeWarnings: boolean;
    includeNotices: boolean;
    ignore: readonly string[];
}
export interface AdapterPlan {
    jobs: readonly ScanJob[];
    reporter: ReporterName;
    level: Pa11yLevel;
    threshold: number;
}
export interface ParsedCliArguments {
    mode: CliMode;
    urls: string[];
    configPath?: string;
    reporter?: ReporterName;
    timeoutMs?: number;
    standard?: string;
    level?: Pa11yLevel;
    threshold?: number;
    ignore: string[];
    includeWarnings?: boolean;
    includeNotices?: boolean;
    browser?: AriadaBrowser;
}
export interface WritableOutput {
    write(chunk: string): void;
}
export interface SubprocessRequest {
    command: string;
    args: readonly string[];
    cwd: string;
}
export interface SubprocessResult {
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdout: string;
    stderr: string;
}
export type SubprocessRunner = (request: SubprocessRequest) => Promise<SubprocessResult>;
export interface AriadaCommand {
    executable: string;
    prefixArgs: readonly string[];
}
export {};
