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
import { KlaviyoAriadaError } from './errors.js';
import { startExportServer, type ExportServer } from './export-server.js';
import { invokeAriadaScanner } from './process-boundary.js';
import { parseCliScanV1 } from './result.js';
import { ARIADA_SEVERITIES, type KlaviyoHostedSurface, type KlaviyoScanOptions, type KlaviyoScanResult, type KlaviyoScanSource } from './types.js';

const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024;

const HOSTED_SURFACES: readonly KlaviyoHostedSurface[] = [
  'landing-page',
  'signup-form',
  'email-web-view',
];

function normalizeUrl(input: string): string {
  let parsed: URL;
  try {
    parsed = new URL(input);
  }
  catch {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Invalid hosted Klaviyo URL: ${input}`);
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
    throw new KlaviyoAriadaError('INVALID_INPUT', 'Hosted Klaviyo input must be an absolute HTTP(S) URL without embedded credentials');
  }
  return parsed.href;
}

function validateOptions(options: KlaviyoScanOptions): {
  readonly browser: 'chromium' | 'firefox' | 'webkit';
  readonly severityThreshold: (typeof ARIADA_SEVERITIES)[number];
  readonly timeoutMs: number;
} {
  const browser = options.browser ?? 'chromium';
  if (browser !== 'chromium' && browser !== 'firefox' && browser !== 'webkit') {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Unsupported browser: ${String(browser)}`);
  }
  const severityThreshold = options.severityThreshold ?? 'moderate';
  if (!ARIADA_SEVERITIES.includes(severityThreshold)) {
    throw new KlaviyoAriadaError('INVALID_INPUT', `Unsupported severity threshold: ${String(severityThreshold)}`);
  }
  const timeoutMs = options.timeoutMs ?? 30_000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new KlaviyoAriadaError('INVALID_INPUT', 'timeoutMs must be a positive safe integer');
  }
  return { browser, severityThreshold, timeoutMs };
}

function validateSource(source: KlaviyoScanSource): void {
  if (source.kind === 'hosted-url') {
    if (!HOSTED_SURFACES.includes(source.surface)) {
      throw new KlaviyoAriadaError('INVALID_INPUT', `Unsupported Klaviyo hosted surface: ${source.surface}`);
    }
    return;
  }
  if (source.kind !== 'exported-html' || source.surface !== 'email-template-export') {
    throw new KlaviyoAriadaError('INVALID_INPUT', 'Unsupported Klaviyo scan source');
  }
}

export async function scanKlaviyo(source: KlaviyoScanSource, options: KlaviyoScanOptions = {}): Promise<KlaviyoScanResult> {
  validateSource(source);
  const scannerOptions = validateOptions(options);
  const outputDirectory = resolve(options.outputDirectory ?? 'klaviyo-ariada-output');
  const artifactPath = resolve(outputDirectory, 'scan.json');
  await mkdir(outputDirectory, { recursive: true });
  await rm(artifactPath, { force: true });
  let exportServer: ExportServer | undefined;
  let normalizedSource: KlaviyoScanSource;
  let targetUrl: string;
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
    const processResult = await invokeAriadaScanner(targetUrl, outputDirectory, {
      ...scannerOptions,
      ...(options.runtime === undefined ? {} : { runtime: options.runtime }),
    });
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
      throw new KlaviyoAriadaError('SCANNER_PROCESS_FAILED', `Ariada scanner exited with code ${processResult.exitCode}`, {
        exitCode: processResult.exitCode,
        stdout: processResult.stdout,
        stderr: processResult.stderr,
      });
    }
    let rawArtifact: string;
    try {
      // One open, and both questions asked of the handle. Asking the path
      // twice — once for its kind and size, once for its bytes — leaves a gap
      // in which the name can come to mean a different file, and the answer
      // to the first question then vouches for the second one's contents.
      // (Recorded divergence from dist/, whose recovered form asked twice;
      // see the release registry.)
      const handle = await open(artifactPath, 'r');
      try {
        const artifactStats = await handle.stat();
        if (!artifactStats.isFile() || artifactStats.size > MAX_ARTIFACT_BYTES) {
          throw new Error(`scan.json must be a regular file no larger than ${MAX_ARTIFACT_BYTES} bytes`);
        }
        rawArtifact = await handle.readFile('utf8');
      }
      finally {
        await handle.close();
      }
    }
    catch (error) {
      throw new KlaviyoAriadaError('SCAN_ARTIFACT_INVALID', `Ariada did not produce a readable scan.json at ${artifactPath}`, { cause: error instanceof Error ? error.message : String(error) });
    }
    const scan = parseCliScanV1(rawArtifact);
    if (scan.url !== targetUrl) {
      throw new KlaviyoAriadaError('SCAN_ARTIFACT_INVALID', 'Ariada scan.json URL does not match the invoked target URL', { expected: targetUrl, actual: scan.url });
    }
    if (scan.exitCode !== processResult.exitCode) {
      throw new KlaviyoAriadaError('SCAN_ARTIFACT_INVALID', 'Ariada process exit code does not match scan.json exitCode', { processExitCode: processResult.exitCode, artifactExitCode: scan.exitCode });
    }
    return {
      source: normalizedSource,
      targetUrl,
      artifactPath,
      process: {
        ...processResult,
        exitCode: processResult.exitCode as 0 | 1,
      },
      scan,
    };
  }
  finally {
    await exportServer?.close();
  }
}
