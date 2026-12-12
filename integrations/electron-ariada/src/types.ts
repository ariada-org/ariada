// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { AriadaScanEnvelope, AriadaSeverity } from './report.js';

export type ScanMode = 'gate' | 'report';
export type AriadaBrowser = 'chromium' | 'firefox' | 'webkit';

export interface ProcessRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly maxOutputBytes: number;
}

export interface ProcessResult {
  readonly exitCode: number;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

export interface AriadaInvocation {
  readonly command: string;
  readonly prefixArgs?: readonly string[];
}

export interface ScanElectronRendererOptions {
  readonly projectRoot?: string;
  readonly configPath?: string;
  readonly rendererUrl?: string;
  readonly rendererPath?: string;
  readonly outputDir?: string;
  readonly mode?: ScanMode;
  readonly browser?: AriadaBrowser;
  readonly severityThreshold?: AriadaSeverity;
  readonly timeoutMs?: number;
  readonly invocation?: AriadaInvocation;
  readonly runner?: ProcessRunner;
}

export interface ElectronScanResult {
  readonly passed: boolean;
  readonly mode: ScanMode;
  readonly cliExitCode: 0 | 1;
  readonly findingCount: number;
  readonly severityCounts: Readonly<Record<AriadaSeverity, number>>;
  readonly targetKind: 'url' | 'path';
  readonly targetUrl: string;
  readonly servedLocally: boolean;
  readonly outputDir: string;
  readonly reportPath: string;
  readonly stdout: string;
  readonly stderr: string;
  readonly report: AriadaScanEnvelope;
}
