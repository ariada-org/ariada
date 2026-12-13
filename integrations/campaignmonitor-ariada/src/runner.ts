// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/runner.js` and `dist/runner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { mkdir, open, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

import { CampaignMonitorAriadaError } from './errors.js';
import { startExportServer } from './export-server.js';
import { invokeAriadaScanner } from './scanner-boundary.js';
import { parseCliScanV1 } from './result.js';
import { ARIADA_SEVERITIES } from './types.js';
import type { ExportServer } from './export-server.js';
import type { AriadaRuntime, ScannerInvocation } from './scanner-boundary.js';
import type {
  AriadaScanExitCode,
  AriadaSeverity,
  CampaignMonitorHostedSurface,
  CampaignMonitorScanOptions,
  CampaignMonitorScanResult,
  CampaignMonitorScanSource,
} from './types.js';

const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024;

const HOSTED_SURFACES: readonly CampaignMonitorHostedSurface[] = [
  'landing-page',
  'signup-page',
  'campaign-web-view',
];

function normalizeUrl(input: string): string {
  let parsed: URL;
  try {
    parsed = new URL(input);
  }
  catch {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Invalid published Campaign Monitor URL: ' + input);
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username.length > 0 ||
    parsed.password.length > 0) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Published Campaign Monitor input must be an absolute HTTP(S) URL without credentials');
  }
  return parsed.href;
}

function validatedOptions(options: CampaignMonitorScanOptions): {
  readonly browser: 'chromium' | 'firefox' | 'webkit';
  readonly severityThreshold: AriadaSeverity;
  readonly timeoutMs: number;
} {
  const browser = options.browser ?? 'chromium';
  if (browser !== 'chromium' && browser !== 'firefox' && browser !== 'webkit') {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Unsupported browser: ' + String(browser));
  }
  const severityThreshold = options.severityThreshold ?? 'moderate';
  if (!ARIADA_SEVERITIES.includes(severityThreshold)) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Unsupported severity threshold: ' + String(severityThreshold));
  }
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'timeoutMs must be a positive safe integer');
  }
  return { browser, severityThreshold, timeoutMs };
}

function validateSource(source: CampaignMonitorScanSource): void {
  if (source.kind === 'hosted-url') {
    if (!HOSTED_SURFACES.includes(source.surface)) {
      throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Unsupported Campaign Monitor hosted surface: ' + String(source.surface));
    }
    return;
  }
  if (source.kind !== 'exported-html' || source.surface !== 'campaign-html-export') {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Unsupported Campaign Monitor scan source');
  }
}

async function readArtifact(artifactPath: string): Promise<string> {
  try {
    // One open, and both questions asked of the handle. Asking the path twice —
    // once for its kind and size, once for its bytes — leaves a gap in which the
    // name can come to mean a different file, and the answer to the first
    // question then vouches for the second one's contents. The size bound is
    // the part that matters: it exists so an artifact cannot exhaust memory,
    // and that is exactly the guarantee the gap removes. (Recorded divergence
    // from dist/, whose recovered form asked twice; see the release registry.)
    const handle = await open(artifactPath, 'r');
    try {
      const details = await handle.stat();
      if (!details.isFile() || details.size > MAX_ARTIFACT_BYTES) {
        throw new Error('scan.json must be a regular file no larger than ' + MAX_ARTIFACT_BYTES + ' bytes');
      }
      return await handle.readFile('utf8');
    }
    finally {
      await handle.close();
    }
  }
  catch (error) {
    throw new CampaignMonitorAriadaError('SCAN_ARTIFACT_INVALID', 'Ariada did not produce a readable scan.json at ' + artifactPath, { cause: error instanceof Error ? error.message : String(error) });
  }
}

function requireScanExit(invocation: ScannerInvocation): AriadaScanExitCode {
  if (invocation.exitCode !== 0 && invocation.exitCode !== 1) {
    throw new CampaignMonitorAriadaError('SCANNER_FAILED', 'Ariada runScan returned exit code ' + invocation.exitCode, {
      exitCode: invocation.exitCode,
      stdout: invocation.stdout,
      stderr: invocation.stderr,
    });
  }
  return invocation.exitCode;
}

export async function scanCampaignMonitor(source: CampaignMonitorScanSource, options: CampaignMonitorScanOptions = {}): Promise<CampaignMonitorScanResult> {
  return scanCampaignMonitorWithRuntime(source, options);
}

export async function scanCampaignMonitorWithRuntime(source: CampaignMonitorScanSource, options: CampaignMonitorScanOptions = {}, runtime: AriadaRuntime = {}): Promise<CampaignMonitorScanResult> {
  validateSource(source);
  const scannerOptions = validatedOptions(options);
  const outputDirectory = resolve(options.outputDirectory ?? 'campaignmonitor-ariada-output');
  const artifactPath = resolve(outputDirectory, 'scan.json');
  await mkdir(outputDirectory, { recursive: true });
  await rm(artifactPath, { force: true });
  let exportServer: ExportServer | undefined;
  let normalizedSource: CampaignMonitorScanSource | undefined;
  let targetUrl: string | undefined;
  if (source.kind === 'hosted-url') {
    targetUrl = normalizeUrl(source.url);
    normalizedSource = { ...source, url: targetUrl };
  }
  else {
    exportServer = await startExportServer(source.path);
    targetUrl = exportServer.url;
    normalizedSource = { ...source, path: exportServer.filePath };
  }
  try {
    const invocation = await invokeAriadaScanner(targetUrl, outputDirectory, {
      ...scannerOptions,
      allowLoopback: source.kind === 'exported-html',
    }, runtime);
    const invocationExitCode = requireScanExit(invocation);
    const scan = parseCliScanV1(await readArtifact(artifactPath));
    if (scan.url !== targetUrl) {
      throw new CampaignMonitorAriadaError('SCAN_ARTIFACT_INVALID', 'Ariada scan.json URL does not match the invoked target URL', { expected: targetUrl, actual: scan.url });
    }
    if (scan.exitCode !== invocationExitCode) {
      throw new CampaignMonitorAriadaError('SCAN_ARTIFACT_INVALID', 'Ariada runScan exit code does not match scan.json exitCode', { invocationExitCode, artifactExitCode: scan.exitCode });
    }
    return {
      source: normalizedSource,
      targetUrl,
      artifactPath,
      invocation: {
        ...invocation,
        exitCode: invocationExitCode,
      },
      scan,
    };
  }
  finally {
    await exportServer?.close();
  }
}
