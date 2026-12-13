// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const SEVERITIES = ['minor', 'moderate', 'serious', 'critical'] as const;
export const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
export const MODES = ['gate', 'report'] as const;

export type Severity = (typeof SEVERITIES)[number];
export type Browser = (typeof BROWSERS)[number];
export type ScanMode = (typeof MODES)[number];

export interface CordovaAriadaConfig {
  $schema?: string;
  wwwDir?: string;
  entry?: string;
  reportDir?: string;
  mode?: ScanMode;
  severityThreshold?: Severity;
  browser?: Browser;
  timeoutMs?: number;
  domains?: readonly string[];
}

export interface AriadaInvocation {
  command: string;
  prefixArgs?: readonly string[];
}

export interface ProcessRequest {
  command: string;
  args: readonly string[];
  cwd: string;
  timeoutMs: number;
  env?: Readonly<NodeJS.ProcessEnv>;
}

export interface ProcessResult {
  exitCode: number;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

export interface AriadaElementRef {
  selector: string;
  backendNodeId?: number;
  role?: string;
  name?: string;
}

export interface AriadaRegulatoryRef {
  framework: 'WCAG' | 'EN 301 549' | 'ADA' | 'EAA' | 'GDPR' | 'Section 508';
  code: string;
}

export interface AriadaFinding {
  id: string;
  scanId: string;
  domain: string;
  ruleId: string;
  severity: Severity;
  element: AriadaElementRef;
  message: string;
  criterion?: string;
  wcagMapping?: readonly string[];
  regulatoryMapping?: readonly AriadaRegulatoryRef[];
  fingerprint?: string;
  confidence?: number;
}

export interface AriadaInteraction {
  id: string;
  type: 'conflict' | 'synergy';
  domains: readonly string[];
  elementKey: string;
  predictedEffect: string;
  confidence: number;
}

export interface AriadaSystemicIssue {
  domain: string;
  ruleId: string;
  affectedSites: readonly string[];
}

export interface AriadaDivergence {
  domain: string;
  ruleId: string;
  failingSites: readonly string[];
  passingSites: readonly string[];
}

export interface AriadaMultiDomainReport {
  sites: readonly string[];
  domains: readonly string[];
  grid: Readonly<Record<string, Readonly<Record<string, readonly AriadaFinding[]>>>>;
  interactions: readonly AriadaInteraction[];
  crossSite: {
    systemic: readonly AriadaSystemicIssue[];
    divergence: readonly AriadaDivergence[];
  };
  aggregateFindings?: readonly AriadaFinding[];
}

export interface ResolvedCordovaAriadaConfig {
  projectRoot: string;
  wwwDir: string;
  entry: string;
  reportDir: string;
  mode: ScanMode;
  severityThreshold: Severity;
  browser: Browser;
  timeoutMs: number;
  domains: readonly string[];
}

export interface ScanCordovaOptions {
  projectRoot: string;
  configPath?: string;
  wwwDir?: string;
  entry?: string;
  reportDir?: string;
  mode?: ScanMode;
  severityThreshold?: Severity;
  browser?: Browser;
  timeoutMs?: number;
  domains?: readonly string[];
  invocation?: AriadaInvocation;
  runner?: ProcessRunner;
}

export interface CordovaScanResult {
  passed: boolean;
  mode: ScanMode;
  cliExitCode: 0 | 1;
  findingCount: number;
  severityCounts: Readonly<Record<Severity, number>>;
  url: string;
  wwwDir: string;
  reportPath: string;
  stdout: string;
  stderr: string;
  report: AriadaMultiDomainReport;
}
