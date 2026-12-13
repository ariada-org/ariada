// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada.js` and `dist/ariada.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolveFrontend,
  type BrowserName,
  type FrontendTarget,
  type ResolveFrontendOptions,
  type Severity,
} from './config.js';
import {
  parseAriadaCliScan,
  parseAriadaReport,
  summarizeReport,
  type AriadaReport,
  type ReportSummary,
} from './report.js';
import { serveFrontendDist, type LoopbackStaticServer } from './server.js';

export interface ProcessRequest {
  readonly command: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly shell: false;
  readonly timeoutMs: number;
  readonly outputLimitBytes: number;
}

export interface ProcessResult {
  readonly exitCode: number;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

export interface InvokeAriadaOptions {
  readonly targetUrl: string;
  readonly outputDir: string;
  readonly cwd: string;
  readonly severityThreshold: Severity;
  readonly browser: BrowserName;
  readonly timeoutMs: number;
  readonly domains?: readonly string[];
  readonly ariadaConfigPath?: string;
  readonly cliEntrypoint?: string;
  readonly runner?: ProcessRunner;
  readonly processTimeoutMs?: number;
}

export interface AriadaInvocation {
  readonly report: AriadaReport;
  readonly reportPath: string;
  readonly process: ProcessResult;
}

export interface TauriAuditOptions extends ResolveFrontendOptions {
  readonly outputDir?: string;
  readonly severityThreshold?: Severity;
  readonly browser?: BrowserName;
  readonly timeoutMs?: number;
  readonly domains?: readonly string[];
  readonly ariadaConfigPath?: string;
  readonly cliEntrypoint?: string;
  readonly runner?: ProcessRunner;
  readonly processTimeoutMs?: number;
}

export interface TauriAuditResult extends AriadaInvocation {
  readonly target: FrontendTarget;
  readonly scannedUrl: string;
  readonly summary: ReportSummary;
}

export class AriadaCliError extends Error {
  readonly processResult: ProcessResult | undefined;
  override readonly name = 'AriadaCliError';
  constructor(
    message: string,
    processResult: ProcessResult | undefined = undefined,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.processResult = processResult;
  }
}

export const spawnProcess: ProcessRunner = async (request) => {
  return await new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(request.command, [...request.args], {
      cwd: request.cwd,
      env: request.env,
      shell: request.shell,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;
    const finishWithError = (error: AriadaCliError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      rejectProcess(error);
    };
    const capture = (chunks: Buffer[], chunk: Buffer) => {
      outputBytes += chunk.byteLength;
      if (outputBytes > request.outputLimitBytes) {
        finishWithError(
          new AriadaCliError(`Ariada CLI output exceeded ${request.outputLimitBytes} bytes`),
        );
        return;
      }
      chunks.push(chunk);
    };
    child.stdout.on('data', (chunk) => capture(stdout, chunk));
    child.stderr.on('data', (chunk) => capture(stderr, chunk));
    child.once('error', (error) =>
      finishWithError(
        new AriadaCliError(`Cannot start Ariada CLI: ${error.message}`, undefined, {
          cause: error,
        }),
      ),
    );
    child.once('close', (exitCode, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (exitCode === null) {
        rejectProcess(
          new AriadaCliError(
            `Ariada CLI ended without an exit code (signal ${signal ?? 'unknown'})`,
          ),
        );
        return;
      }
      resolveProcess({
        exitCode,
        signal,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    });
    const timer = setTimeout(() => {
      finishWithError(
        new AriadaCliError(`Ariada CLI exceeded process timeout ${request.timeoutMs}ms`),
      );
    }, request.timeoutMs);
    timer.unref();
  });
};

export async function resolveAriadaCliEntrypoint(
  explicitPath?: string,
): Promise<string> {
  let path: string;
  if (explicitPath !== undefined) {
    path = resolve(explicitPath);
  } else {
    let packageEntry: string;
    try {
      packageEntry = import.meta.resolve('@ariada-org/cli');
    } catch (error) {
      throw new AriadaCliError(
        'Cannot resolve @ariada-org/cli; install dependency 0.1.0 or set ariadaCli',
        undefined,
        { cause: error },
      );
    }
    const packageUrl = new URL(packageEntry);
    if (packageUrl.protocol !== 'file:') {
      throw new AriadaCliError(
        `@ariada-org/cli resolved to unsupported protocol ${packageUrl.protocol}`,
      );
    }
    path = fileURLToPath(new URL('./bin.js', packageUrl));
  }
  try {
    const info = await stat(path);
    if (!info.isFile()) throw new Error('not a regular file');
  } catch (error) {
    throw new AriadaCliError(
      `Ariada CLI entry is unavailable at ${path}: ${errorMessage(error)}`,
      undefined,
      { cause: error },
    );
  }
  return path;
}

export async function invokeAriada(
  options: InvokeAriadaOptions,
): Promise<AriadaInvocation> {
  const outputDir = resolve(options.outputDir);
  const reportPath = join(outputDir, 'multi-domain-report.json');
  const legacyReportPath = join(outputDir, 'scan.json');
  const cliEntrypoint = await resolveAriadaCliEntrypoint(options.cliEntrypoint);
  await mkdir(outputDir, { recursive: true });
  await removeReportArtifacts(reportPath, legacyReportPath);
  const request = buildCliRequest(options, cliEntrypoint, outputDir);
  const runner = options.runner ?? spawnProcess;
  const processResult = await runCliWithRetries(runner, request, reportPath, legacyReportPath);
  assertCliSucceeded(processResult);
  const { reportText, actualReportPath, legacy } = await readReportText(
    reportPath,
    legacyReportPath,
    processResult,
  );
  const report = parseCliReport(reportText, legacy, processResult);
  return { report, reportPath: actualReportPath, process: processResult };
}

function buildCliRequest(
  options: InvokeAriadaOptions,
  cliEntrypoint: string,
  outputDir: string,
): ProcessRequest {
  const args = [
    cliEntrypoint,
    'scan',
    options.targetUrl,
    '--format',
    'json',
    '--output-dir',
    outputDir,
    '--browser',
    options.browser,
    '--severity-threshold',
    options.severityThreshold,
    '--timeout-ms',
    String(options.timeoutMs),
    '--allow-private',
  ];
  if (options.domains !== undefined && options.domains.length > 0) {
    args.push('--domains', options.domains.join(','));
  }
  if (options.ariadaConfigPath !== undefined) {
    args.push('--config', resolve(options.ariadaConfigPath));
  }
  return {
    command: process.execPath,
    args,
    cwd: resolve(options.cwd),
    env: { ...process.env, NO_COLOR: '1' },
    shell: false,
    timeoutMs: options.processTimeoutMs ?? options.timeoutMs + 30_000,
    outputLimitBytes: 1_048_576,
  };
}

async function runCliWithRetries(
  runner: ProcessRunner,
  request: ProcessRequest,
  reportPath: string,
  legacyReportPath: string,
): Promise<ProcessResult> {
  try {
    let activeRequest = request;
    let processResult = await runner(activeRequest);
    for (let compatibilityAttempt = 0; compatibilityAttempt < 2; compatibilityAttempt += 1) {
      const unsupportedFlag = rejectedOptionalFlag(processResult);
      if (unsupportedFlag === undefined) break;
      await removeReportArtifacts(reportPath, legacyReportPath);
      activeRequest = {
        ...activeRequest,
        args: withoutFlag(activeRequest.args, unsupportedFlag),
      };
      processResult = await runner(activeRequest);
    }
    return processResult;
  } catch (error) {
    if (error instanceof AriadaCliError) throw error;
    throw new AriadaCliError(
      `Ariada CLI runner failed: ${errorMessage(error)}`,
      undefined,
      { cause: error },
    );
  }
}

function assertCliSucceeded(processResult: ProcessResult): void {
  if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
    throw new AriadaCliError(
      `Ariada CLI failed with exit ${processResult.exitCode}: ${conciseStderr(processResult.stderr)}`,
      processResult,
    );
  }
}

async function readReportText(
  reportPath: string,
  legacyReportPath: string,
  processResult: ProcessResult,
): Promise<{ reportText: string; actualReportPath: string; legacy: boolean }> {
  try {
    return { reportText: await readFile(reportPath, 'utf8'), actualReportPath: reportPath, legacy: false };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new AriadaCliError(
        `Cannot read Ariada report at ${reportPath}: ${errorMessage(error)}`,
        processResult,
        { cause: error },
      );
    }
    try {
      return {
        reportText: await readFile(legacyReportPath, 'utf8'),
        actualReportPath: legacyReportPath,
        legacy: true,
      };
    } catch (legacyError) {
      throw new AriadaCliError(
        `Ariada CLI exit ${processResult.exitCode} produced neither ${reportPath} nor ${legacyReportPath}: ${errorMessage(legacyError)}`,
        processResult,
        { cause: legacyError },
      );
    }
  }
}

function parseCliReport(
  reportText: string,
  legacy: boolean,
  processResult: ProcessResult,
): AriadaReport {
  try {
    return legacy ? parseAriadaCliScan(reportText) : parseAriadaReport(reportText);
  } catch (error) {
    throw new AriadaCliError(
      `Ariada CLI produced an invalid canonical report: ${errorMessage(error)}`,
      processResult,
      { cause: error },
    );
  }
}

export async function runTauriAudit(
  options: TauriAuditOptions,
): Promise<TauriAuditResult> {
  const target = await resolveFrontend(options);
  let server: LoopbackStaticServer | undefined;
  try {
    const scannedUrl =
      target.kind === 'url'
        ? target.url
        : (server = await serveFrontendDist(target.directory)).url;
    const invocation = await invokeAriada({
      targetUrl: scannedUrl,
      outputDir: options.outputDir ?? join(target.projectRoot, 'ariada-output', 'tauri'),
      cwd: target.projectRoot,
      severityThreshold: options.severityThreshold ?? 'moderate',
      browser: options.browser ?? 'chromium',
      timeoutMs: options.timeoutMs ?? 30_000,
      ...(options.domains === undefined ? {} : { domains: options.domains }),
      ...(options.ariadaConfigPath === undefined
        ? {}
        : { ariadaConfigPath: options.ariadaConfigPath }),
      ...(options.cliEntrypoint === undefined ? {} : { cliEntrypoint: options.cliEntrypoint }),
      ...(options.runner === undefined ? {} : { runner: options.runner }),
      ...(options.processTimeoutMs === undefined
        ? {}
        : { processTimeoutMs: options.processTimeoutMs }),
    });
    return {
      ...invocation,
      target,
      scannedUrl,
      summary: summarizeReport(invocation.report, options.severityThreshold ?? 'moderate'),
    };
  } finally {
    await server?.close();
  }
}

function conciseStderr(stderr: string): string {
  const normalized = stderr.trim().replace(/\s+/g, ' ');
  if (normalized === '') return 'no stderr';
  return normalized.length <= 600 ? normalized : `${normalized.slice(0, 597)}...`;
}

function rejectedOptionalFlag(result: ProcessResult): string | undefined {
  if (result.exitCode !== 2) return undefined;
  const match = /unknown option ['"](--allow-private|--domains)['"]/i.exec(
    `${result.stdout}\n${result.stderr}`,
  );
  return match?.[1];
}

function withoutFlag(args: readonly string[], flag: string): string[] {
  const index = args.indexOf(flag);
  if (index === -1) return args as string[];
  const valueCount = flag === '--domains' ? 1 : 0;
  return args.filter((_, candidateIndex) => candidateIndex < index || candidateIndex > index + valueCount);
}

async function removeReportArtifacts(...paths: string[]): Promise<void> {
  await Promise.all(paths.map(async (path) => rm(path, { force: true })));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
