// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner.js` and `dist/scanner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { spawn } from 'node:child_process';
import { constants as fsConstants } from 'node:fs';
import { mkdtemp, open, readFile, rm, stat, type FileHandle } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { isIP } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { AriadaProcessError } from './errors.js';
import { parseAriadaCliJson } from './parser.js';
import type { AriadaImpact, ParsedAriadaScan } from './types.js';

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
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

export interface ScanPublishedPageOptions {
  readonly severityThreshold?: AriadaImpact;
  readonly browser?: 'chromium' | 'firefox' | 'webkit';
  readonly scanTimeoutMs?: number;
  readonly processTimeoutMs?: number;
  readonly cliEntrypoint?: string;
  readonly cwd?: string;
  readonly environment?: NodeJS.ProcessEnv;
  readonly runner?: ProcessRunner;
}

export interface ScanInvocation {
  readonly result: ParsedAriadaScan;
  readonly rawReport: string;
  readonly process: ProcessResult;
}

const MAX_REPORT_BYTES = 1024 * 1024;
const DEFAULT_OUTPUT_LIMIT = 256 * 1024;

function conciseOutput(value: string): string {
  const normalized = value.trim().replace(/\s+/gu, ' ');
  if (normalized.length === 0)
    return 'no diagnostic output';
  return normalized.length <= 600 ? normalized : `${normalized.slice(0, 597)}...`;
}

export const spawnAriadaProcess: ProcessRunner = async (request) => new Promise((resolvePromise, rejectPromise) => {
  const child = spawn(request.command, [...request.args], {
    cwd: request.cwd,
    env: request.env,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stdout: Buffer[] = [];
  const stderr: Buffer[] = [];
  let outputBytes = 0;
  let failure: AriadaProcessError | undefined;
  let settled = false;
  const timer = setTimeout(() => {
    failure = new AriadaProcessError('E_PROCESS_TIMEOUT', `Ariada process exceeded ${request.timeoutMs} ms`);
    child.kill('SIGKILL');
  }, request.timeoutMs);
  timer.unref();
  const rejectOnce = (error: AriadaProcessError): void => {
    if (settled)
      return;
    settled = true;
    clearTimeout(timer);
    rejectPromise(error);
  };
  const collect = (target: Buffer[], chunk: Buffer | string): void => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    outputBytes += buffer.byteLength;
    if (outputBytes > request.outputLimitBytes) {
      failure = new AriadaProcessError('E_PROCESS_OUTPUT_LIMIT', `Ariada process output exceeded ${request.outputLimitBytes} bytes`);
      child.kill('SIGKILL');
      return;
    }
    target.push(buffer);
  };
  child.stdout.on('data', (chunk) => collect(stdout, chunk));
  child.stderr.on('data', (chunk) => collect(stderr, chunk));
  child.once('error', (error) => {
    rejectOnce(new AriadaProcessError('E_PROCESS_START', 'Unable to start Ariada CLI', { cause: error }));
  });
  child.once('close', (exitCode, signal) => {
    if (settled)
      return;
    settled = true;
    clearTimeout(timer);
    if (failure !== undefined) {
      rejectPromise(failure);
      return;
    }
    resolvePromise({
      exitCode,
      signal,
      stdout: Buffer.concat(stdout).toString('utf8'),
      stderr: Buffer.concat(stderr).toString('utf8'),
    });
  });
});

function isAriadaCliManifest(manifest: { readonly name?: unknown; readonly version?: unknown }): boolean {
  return manifest.name === '@ariada-org/cli' && manifest.version === '0.1.0';
}

function configuredBin(manifest: { readonly bin?: unknown }): string | undefined {
  if (typeof manifest.bin === 'string')
    return manifest.bin;
  if (typeof manifest.bin === 'object' && manifest.bin !== null)
    return Object.values(manifest.bin).find((value: unknown) => typeof value === 'string') as string | undefined;
  return undefined;
}

async function installedEntrypointIn(searchPath: string): Promise<string | undefined> {
  const packageDirectory = join(searchPath, '@ariada-org', 'cli');
  try {
    const manifest = JSON.parse(await readFile(join(packageDirectory, 'package.json'), 'utf8'));
    if (!isAriadaCliManifest(manifest))
      return undefined;
    const bin = configuredBin(manifest);
    if (bin === undefined)
      return undefined;
    return resolve(packageDirectory, bin);
  }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      throw error;
    return undefined;
  }
}

async function findInstalledEntrypoint(): Promise<string | undefined> {
  const searchPaths = createRequire(import.meta.url).resolve.paths('@ariada-org/cli') ?? [];
  for (const searchPath of searchPaths) {
    const installedBin = await installedEntrypointIn(searchPath);
    if (installedBin !== undefined)
      return installedBin;
  }
  return undefined;
}

async function requireEntrypointFile(entrypoint: string): Promise<void> {
  try {
    const info = await stat(entrypoint);
    if (!info.isFile())
      throw new Error('not a regular file');
  }
  catch (error) {
    throw new AriadaProcessError('E_CLI_RESOLVE', `Ariada CLI entrypoint is unavailable at ${entrypoint}`, { cause: error });
  }
}

export async function resolveAriadaCliEntrypoint(explicitPath?: string): Promise<string> {
  let entrypoint: string;
  if (explicitPath !== undefined) {
    entrypoint = resolve(explicitPath);
  }
  else {
    const installedBin = await findInstalledEntrypoint();
    if (installedBin === undefined) {
      throw new AriadaProcessError('E_CLI_RESOLVE', 'Cannot resolve installed @ariada-org/cli@0.1.0');
    }
    entrypoint = installedBin;
  }
  await requireEntrypointFile(entrypoint);
  return entrypoint;
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const first = parts[0] ?? 0;
  const second = parts[1] ?? 0;
  return (first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    first >= 224);
}

export function normalizePublishedUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    throw new TypeError('url must be a non-empty string no longer than 2048 characters');
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  }
  catch {
    throw new TypeError('url must be an absolute HTTP or HTTPS URL');
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username !== '' ||
    parsed.password !== '') {
    throw new TypeError('url must use HTTP(S) and must not contain credentials');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/gu, '');
  if (hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')) {
    throw new TypeError('url must identify a published public host');
  }
  const ipVersion = isIP(hostname);
  if (ipVersion === 6 || (ipVersion === 4 && isPrivateIpv4(hostname))) {
    throw new TypeError('url must not identify a private, reserved, or literal IPv6 address');
  }
  parsed.hash = '';
  return parsed.toString();
}

function expectTimeout(value: number, field: string, maximum: number): number {
  if (!Number.isSafeInteger(value) || value < 1000 || value > maximum) {
    throw new TypeError(`${field} must be an integer from 1000 through ${maximum}`);
  }
  return value;
}

export async function scanPublishedPage(rawUrl: unknown, options: ScanPublishedPageOptions = {}): Promise<ScanInvocation> {
  const targetUrl = normalizePublishedUrl(rawUrl);
  const severityThreshold = options.severityThreshold ?? 'moderate';
  const browser = options.browser ?? 'chromium';
  const scanTimeoutMs = expectTimeout(options.scanTimeoutMs ?? 45_000, 'scanTimeoutMs', 90_000);
  const processTimeoutMs = expectTimeout(options.processTimeoutMs ?? scanTimeoutMs + 15_000, 'processTimeoutMs', 120_000);
  if (processTimeoutMs <= scanTimeoutMs) {
    throw new TypeError('processTimeoutMs must be greater than scanTimeoutMs');
  }
  const cliEntrypoint = await resolveAriadaCliEntrypoint(options.cliEntrypoint);
  const outputDirectory = await mkdtemp(join(tmpdir(), 'hubspot-ariada-'));
  const reportPath = join(outputDirectory, 'scan.json');
  try {
    const request: ProcessRequest = {
      command: process.execPath,
      args: [
        cliEntrypoint,
        'scan',
        targetUrl,
        '--format',
        'json',
        '--output-dir',
        outputDirectory,
        '--browser',
        browser,
        '--severity-threshold',
        severityThreshold,
        '--timeout-ms',
        String(scanTimeoutMs),
      ],
      cwd: resolve(options.cwd ?? process.cwd()),
      env: {
        ...process.env,
        ...options.environment,
        NO_COLOR: '1',
      },
      shell: false,
      timeoutMs: processTimeoutMs,
      outputLimitBytes: DEFAULT_OUTPUT_LIMIT,
    };
    const processResult = await (options.runner ?? spawnAriadaProcess)(request);
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
      throw new AriadaProcessError('E_CLI_EXIT', `Ariada CLI failed with exit ${processResult.exitCode ?? 'null'}: ${conciseOutput(processResult.stderr)}`, processResult.exitCode === null ? {} : { exitCode: processResult.exitCode });
    }
    // One open, and both questions asked of the handle. Asking the path twice
    // — once with `lstat` for its kind and size, once with `readFile` for its
    // bytes — leaves a gap in which the name can come to mean a different
    // file, and the size bound then vouches for contents it never saw.
    // (Recorded divergence from dist/, whose recovered form asked twice; see
    // the release registry.)
    let handle: FileHandle;
    try {
      handle = await open(reportPath, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ELOOP') {
        throw new AriadaProcessError('E_REPORT_TYPE', 'Ariada scan.json must be a regular file');
      }
      throw new AriadaProcessError('E_REPORT_MISSING', 'Ariada CLI did not create scan.json', { exitCode: processResult.exitCode as number, cause: error });
    }
    let rawReport: string;
    try {
      const info = await handle.stat();
      if (!info.isFile()) {
        throw new AriadaProcessError('E_REPORT_TYPE', 'Ariada scan.json must be a regular file');
      }
      if (info.size < 2 || info.size > MAX_REPORT_BYTES) {
        throw new AriadaProcessError('E_REPORT_SIZE', `Ariada scan.json must be between 2 and ${MAX_REPORT_BYTES} bytes`);
      }
      rawReport = await handle.readFile('utf8');
    }
    finally {
      await handle.close();
    }
    let result: ParsedAriadaScan;
    try {
      result = parseAriadaCliJson(rawReport);
    }
    catch (error) {
      throw new AriadaProcessError('E_REPORT_INVALID', 'Ariada CLI produced an invalid cli-scan.v1 artifact', { exitCode: processResult.exitCode as number, cause: error });
    }
    if (result.exitCode !== processResult.exitCode) {
      throw new AriadaProcessError('E_EXIT_MISMATCH', 'Ariada process exit code does not match scan.json exitCode', { exitCode: processResult.exitCode as number });
    }
    if (result.url !== targetUrl) {
      throw new AriadaProcessError('E_URL_MISMATCH', 'Ariada scan.json URL does not match request URL');
    }
    return { result, rawReport, process: processResult };
  }
  finally {
    await rm(outputDirectory, { recursive: true, force: true });
  }
}
