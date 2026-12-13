// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/integration.js` and `dist/integration.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolveScanOptions } from './config.js';
import { SpawnProcessRunner } from './process-runner.js';
import { parseAriadaScanJson } from './report.js';
import { serveBuildOutput } from './static-server.js';
import {
  ARIADA_CLI_PACKAGE,
  ARIADA_CLI_VERSION,
  type AriadaScanReport,
  type BrowserName,
  type IntegrationResult,
  type ProcessResult,
  type ProcessRunner,
  type ReactNativeWebScanOptions,
  type ResolvedScanOptions,
  type Severity,
  type StaticServerHandle,
  type StaticServerFactory,
} from './types.js';

const MAX_CLI_OUTPUT_BYTES = 1_048_576;
const OUTER_TIMEOUT_GRACE_MS = 10_000;

export class AriadaIntegrationError extends Error {
  readonly exitCode: number;

  constructor(message: string, exitCode = 3) {
    super(message);
    this.name = 'AriadaIntegrationError';
    this.exitCode = exitCode;
  }
}

export interface IntegrationDependencies {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  runner?: ProcessRunner;
  ariadaBinPath?: string;
  serverFactory?: StaticServerFactory;
}

export function resolveInstalledAriadaBin(): string {
  return fileURLToPath(new URL('./bin.js', import.meta.resolve(ARIADA_CLI_PACKAGE)));
}

function buildArguments(
  ariadaBinPath: string,
  url: string,
  outputDir: string,
  browser: BrowserName,
  severityThreshold: Severity,
  timeoutMs: number,
): string[] {
  return [
    ariadaBinPath,
    'scan',
    url,
    '--format',
    'json',
    '--output-dir',
    outputDir,
    '--browser',
    browser,
    '--severity-threshold',
    severityThreshold,
    '--timeout-ms',
    String(timeoutMs),
  ];
}

async function writeResultAtomically(
  resultPath: string,
  result: IntegrationResult,
): Promise<void> {
  const temporaryPath = `${resultPath}.${process.pid}.tmp`;
  await writeFile(temporaryPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  await rename(temporaryPath, resultPath);
}

async function resolveTarget(
  options: ResolvedScanOptions,
  serverFactory: StaticServerFactory,
): Promise<{ target: IntegrationResult['target']; server?: StaticServerHandle }> {
  if (options.target.kind === 'build-output') {
    const server = await serverFactory(options.target.path);
    return {
      target: {
        kind: 'build-output',
        path: options.target.path,
        url: server.url,
      },
      server,
    };
  }
  return { target: options.target };
}

async function executeScan(
  runner: ProcessRunner,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv | undefined,
  timeoutMs: number,
): Promise<ProcessResult> {
  try {
    return await runner.run({
      executable: process.execPath,
      args,
      cwd,
      env: { ...process.env, ...env },
      timeoutMs: timeoutMs + OUTER_TIMEOUT_GRACE_MS,
      maxOutputBytes: MAX_CLI_OUTPUT_BYTES,
    });
  } catch (error) {
    throw new AriadaIntegrationError(
      `failed to execute ${ARIADA_CLI_PACKAGE}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function assertExecutionUsable(execution: ProcessResult): void {
  if (execution.exitCode !== 0 && execution.exitCode !== 1) {
    const detail = execution.stderr.trim() || execution.stdout.trim();
    throw new AriadaIntegrationError(
      `${ARIADA_CLI_PACKAGE} exited with code ${execution.exitCode}${detail.length === 0 ? '' : `: ${detail}`}`,
      execution.exitCode,
    );
  }
}

async function readScanReport(scanPath: string): Promise<AriadaScanReport> {
  try {
    return parseAriadaScanJson(await readFile(scanPath, 'utf8'));
  } catch (error) {
    throw new AriadaIntegrationError(
      `cannot parse ${scanPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function assertScanMatches(
  scan: AriadaScanReport,
  execution: ProcessResult,
  target: IntegrationResult['target'],
): void {
  if (scan.exitCode !== execution.exitCode) {
    throw new AriadaIntegrationError(
      `Ariada process exit ${execution.exitCode} disagrees with scan.json exitCode ${scan.exitCode}`,
    );
  }
  if (scan.url !== target.url) {
    throw new AriadaIntegrationError(
      `Ariada scan URL ${scan.url} disagrees with resolved target ${target.url}`,
    );
  }
}

function buildResult(input: {
  options: ResolvedScanOptions;
  target: IntegrationResult['target'];
  scanPath: string;
  resultPath: string;
  args: string[];
  execution: ProcessResult;
  scan: AriadaScanReport;
}): IntegrationResult {
  const { options, target, scanPath, resultPath, args, execution, scan } = input;
  const wouldBlock = scan.exitCode === 1;
  return {
    version: 1,
    integration: '@agonist/react-native-web-ariada',
    mode: options.mode,
    target,
    outputDir: options.outputDir,
    scanPath,
    resultPath,
    cli: {
      package: ARIADA_CLI_PACKAGE,
      version: ARIADA_CLI_VERSION,
      executable: process.execPath,
      args,
      exitCode: scan.exitCode,
      stdout: execution.stdout,
      stderr: execution.stderr,
    },
    scan,
    decision: {
      status: wouldBlock ? 'violations' : 'pass',
      wouldBlock,
      exitCode: options.mode === 'gate' ? scan.exitCode : 0,
    },
  };
}

export async function runReactNativeWebScan(
  input: ReactNativeWebScanOptions,
  dependencies: IntegrationDependencies = {},
): Promise<IntegrationResult> {
  const cwd = dependencies.cwd ?? process.cwd();
  const options = resolveScanOptions(input, cwd);
  const runner = dependencies.runner ?? new SpawnProcessRunner();
  const serverFactory = dependencies.serverFactory ?? serveBuildOutput;
  const ariadaBinPath = dependencies.ariadaBinPath ?? resolveInstalledAriadaBin();
  const scanPath = join(options.outputDir, 'scan.json');
  const resultPath = join(options.outputDir, 'react-native-web-result.json');
  await mkdir(options.outputDir, { recursive: true });
  await Promise.all([rm(scanPath, { force: true }), rm(resultPath, { force: true })]);
  let server: StaticServerHandle | undefined;
  try {
    const resolved = await resolveTarget(options, serverFactory);
    server = resolved.server;
    const target = resolved.target;
    const args = buildArguments(
      ariadaBinPath,
      target.url,
      options.outputDir,
      options.browser,
      options.severityThreshold,
      options.timeoutMs,
    );
    const execution = await executeScan(runner, args, cwd, dependencies.env, options.timeoutMs);
    assertExecutionUsable(execution);
    const scan = await readScanReport(scanPath);
    assertScanMatches(scan, execution, target);
    const result = buildResult({ options, target, scanPath, resultPath, args, execution, scan });
    await writeResultAtomically(resultPath, result);
    return result;
  } finally {
    await server?.close();
  }
}
