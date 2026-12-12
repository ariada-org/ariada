// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scan.js` and `dist/scan.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

import { flattenAriadaFindings, parseAriadaJson, type AriadaScanEnvelope } from './ariada-json.js';
import { resolveCapacitorTarget, type ResolveCapacitorTargetOptions, type ResolvedCapacitorTarget } from './config.js';
import { AriadaInvocationError, CapacitorAriadaError } from './errors.js';
import { runProcess, type ProcessResult, type ProcessRunner } from './process.js';
import { startWebBundleServer, type WebBundleServer } from './server.js';

export interface CapacitorAriadaScanOptions extends ResolveCapacitorTargetOptions {
  readonly outputDir?: string;
  readonly browser?: 'chromium' | 'firefox' | 'webkit';
  readonly severityThreshold?: 'minor' | 'moderate' | 'serious' | 'critical';
  readonly timeoutMs?: number;
  readonly processTimeoutMs?: number;
  readonly processRunner?: ProcessRunner;
  readonly ariadaBinPath?: string;
  readonly env?: Readonly<NodeJS.ProcessEnv>;
}

export interface CapacitorAriadaScanResult {
  readonly target: ResolvedCapacitorTarget;
  readonly scannedUrl: string;
  readonly exitCode: 0 | 1;
  readonly findingsCount: number;
  readonly envelope: AriadaScanEnvelope;
  readonly stdout: string;
  readonly stderr: string;
  readonly artifactPath?: string;
}

const REPORT_FILE = 'scan.json';
const MAX_REPORT_BYTES = 20 * 1024 * 1024;

function isInside(root: string, candidate: string): boolean {
  const pathFromRoot = relative(root, candidate);
  return (pathFromRoot === '' ||
    (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== '..' && !isAbsolute(pathFromRoot)));
}

function positiveInteger(value: number | undefined, fallback: number, label: string): number {
  const selected = value ?? fallback;
  if (!Number.isSafeInteger(selected) || selected <= 0) {
    throw new CapacitorAriadaError('TARGET_INVALID', `${label} must be a positive integer`);
  }
  return selected;
}

async function prepareOutput(projectRoot: string, configuredOutputDir?: string): Promise<{ directory: string; temporary: boolean }> {
  if (configuredOutputDir === undefined) {
    return {
      directory: await mkdtemp(join(tmpdir(), 'capacitor-ariada-')),
      temporary: true,
    };
  }
  if (configuredOutputDir.length === 0 ||
    configuredOutputDir.includes('\0') ||
    isAbsolute(configuredOutputDir) ||
    win32.isAbsolute(configuredOutputDir)) {
    throw new CapacitorAriadaError('PATH_OUTSIDE_PROJECT', 'outputDir must be a non-empty path relative to the project root');
  }
  const lexicalPath = resolve(projectRoot, configuredOutputDir);
  if (!isInside(projectRoot, lexicalPath)) {
    throw new CapacitorAriadaError('PATH_OUTSIDE_PROJECT', 'outputDir escapes the project root');
  }
  await mkdir(lexicalPath, { recursive: true });
  const directory = await realpath(lexicalPath);
  if (!isInside(projectRoot, directory)) {
    throw new CapacitorAriadaError('PATH_OUTSIDE_PROJECT', 'outputDir resolves through a symlink outside the project root');
  }
  return { directory, temporary: false };
}

function defaultAriadaBin(): string {
  const entry = fileURLToPath(import.meta.resolve('@ariada-org/cli'));
  return resolve(dirname(entry), 'bin.js');
}

function invocationFailure(result: ProcessResult): AriadaInvocationError {
  const detail = result.stderr.trim() || result.stdout.trim() || 'no subprocess diagnostics';
  return new AriadaInvocationError({
    message: `Ariada CLI failed with exit code ${String(result.exitCode)}: ${detail}`,
    exitCode: result.exitCode,
    signal: result.signal,
    stdout: result.stdout,
    stderr: result.stderr,
  });
}

async function readReport(path: string): Promise<AriadaScanEnvelope> {
  let source: string;
  try {
    source = await readFile(path, 'utf8');
  }
  catch (error) {
    throw new CapacitorAriadaError('ARIADA_JSON_INVALID', `Ariada did not write the required ${REPORT_FILE} artifact`, { path, cause: error instanceof Error ? error.message : String(error) });
  }
  if (Buffer.byteLength(source) > MAX_REPORT_BYTES) {
    throw new CapacitorAriadaError('ARIADA_JSON_INVALID', `Ariada artifact exceeds ${MAX_REPORT_BYTES} bytes`, { path });
  }
  return parseAriadaJson(source);
}

export async function scanCapacitor(options: CapacitorAriadaScanOptions = {}): Promise<CapacitorAriadaScanResult> {
  const target = await resolveCapacitorTarget(options);
  const timeoutMs = positiveInteger(options.timeoutMs, 30_000, 'timeoutMs');
  const processTimeoutMs = positiveInteger(options.processTimeoutMs, timeoutMs + 15_000, 'processTimeoutMs');
  const browser = options.browser ?? 'chromium';
  const severityThreshold = options.severityThreshold ?? 'moderate';
  const output = await prepareOutput(target.projectRoot, options.outputDir);
  const artifactPath = join(output.directory, REPORT_FILE);
  const processRunner = options.processRunner ?? runProcess;
  let server: WebBundleServer | undefined;
  try {
    await rm(artifactPath, { force: true });
    server = target.kind === 'webDir' ? await startWebBundleServer(target.webDir) : undefined;
    const scannedUrl = server?.url ?? (target.kind === 'url' ? target.url : undefined);
    if (scannedUrl === undefined) {
      throw new CapacitorAriadaError('SERVER_FAILURE', 'Unable to resolve a scan URL');
    }
    const result: ProcessResult = await processRunner({
      command: process.execPath,
      args: [
        options.ariadaBinPath ?? defaultAriadaBin(),
        'scan',
        scannedUrl,
        '--format',
        'json',
        '--output-dir',
        output.directory,
        '--browser',
        browser,
        '--severity-threshold',
        severityThreshold,
        '--timeout-ms',
        String(timeoutMs),
      ],
      cwd: target.projectRoot,
      timeoutMs: processTimeoutMs,
      ...(options.env === undefined ? {} : { env: options.env }),
    });
    if (result.signal !== null || (result.exitCode !== 0 && result.exitCode !== 1)) {
      throw invocationFailure(result);
    }
    const envelope = await readReport(artifactPath);
    if (envelope.exitCode !== result.exitCode) {
      throw new CapacitorAriadaError('ARIADA_JSON_INVALID', `Ariada process exit ${result.exitCode} does not match artifact exit ${envelope.exitCode}`);
    }
    if (new URL(envelope.url).href !== new URL(scannedUrl).href) {
      throw new CapacitorAriadaError('ARIADA_JSON_INVALID', 'Ariada artifact URL does not match the requested target', { requested: scannedUrl, artifact: envelope.url });
    }
    return {
      target,
      scannedUrl,
      exitCode: result.exitCode as 0 | 1,
      findingsCount: flattenAriadaFindings(envelope.report).length,
      envelope,
      stdout: result.stdout,
      stderr: result.stderr,
      ...(output.temporary ? {} : { artifactPath }),
    };
  }
  finally {
    await server?.close();
    if (output.temporary)
      await rm(output.directory, { recursive: true, force: true });
  }
}
