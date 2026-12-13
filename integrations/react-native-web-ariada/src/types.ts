// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const ARIADA_CLI_PACKAGE = '@ariada-org/cli';
export const ARIADA_CLI_VERSION = '0.1.0';
export const INTEGRATION_VERSION = '0.1.0';
export const ARIADA_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';

export type GateMode = 'gate' | 'report';
export type BrowserName = 'chromium' | 'firefox' | 'webkit';
export type Severity = 'critical' | 'serious' | 'moderate' | 'minor';

export interface ReactNativeWebScanOptions {
  mode?: GateMode;
  url?: string;
  buildOutput?: string;
  outputDir?: string;
  browser?: BrowserName;
  severityThreshold?: Severity;
  timeoutMs?: number;
}

export interface ResolvedScanOptions {
  mode: GateMode;
  target:
    | {
        kind: 'url';
        url: string;
      }
    | {
        kind: 'build-output';
        path: string;
      };
  outputDir: string;
  browser: BrowserName;
  severityThreshold: Severity;
  timeoutMs: number;
}

export interface ProcessInvocation {
  executable: string;
  args: readonly string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  maxOutputBytes: number;
}

export interface ProcessResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ProcessRunner {
  run(invocation: ProcessInvocation): Promise<ProcessResult>;
}

export interface StaticServerHandle {
  url: string;
  close(): Promise<void>;
}

export type StaticServerFactory = (directory: string) => Promise<StaticServerHandle>;

export interface AriadaElementReference {
  selector: string;
  backendNodeId?: number;
  role?: string;
  name?: string;
}

export interface AriadaRegulatoryReference {
  framework: 'WCAG' | 'EN 301 549' | 'ADA' | 'EAA' | 'GDPR' | 'Section 508';
  code: string;
}

export interface AriadaFinding {
  id: string;
  scanId: string;
  domain: string;
  ruleId: string;
  severity: Severity;
  element: AriadaElementReference;
  message: string;
  criterion?: string;
  wcagMapping?: string[];
  regulatoryMapping?: AriadaRegulatoryReference[];
  fingerprint?: string;
  confidence?: number;
}

export interface AriadaImpactCounts {
  critical: number;
  serious: number;
  moderate: number;
  minor: number;
}

export interface AriadaScanReport {
  $schema: typeof ARIADA_SCAN_SCHEMA;
  url: string;
  scanId: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  summary: {
    total: number;
    byImpact: AriadaImpactCounts;
  };
  report: Readonly<Record<string, unknown>>;
  findings: readonly AriadaFinding[];
  exitCode: 0 | 1;
}

export interface IntegrationResult {
  version: 1;
  integration: '@agonist/react-native-web-ariada';
  mode: GateMode;
  target:
    | {
        kind: 'url';
        url: string;
      }
    | {
        kind: 'build-output';
        path: string;
        url: string;
      };
  outputDir: string;
  scanPath: string;
  resultPath: string;
  cli: {
    package: typeof ARIADA_CLI_PACKAGE;
    version: typeof ARIADA_CLI_VERSION;
    executable: string;
    args: readonly string[];
    exitCode: 0 | 1;
    stdout: string;
    stderr: string;
  };
  scan: AriadaScanReport;
  decision: {
    status: 'pass' | 'violations';
    wouldBlock: boolean;
    exitCode: 0 | 1;
  };
}
