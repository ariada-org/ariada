// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/integration.js` and `dist/integration.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { mkdir, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { resolveElectronSettings } from './config.js';
import { AriadaGateError, AriadaProcessError, ElectronAriadaError } from './errors.js';
import { processRequest, resolveInstalledAriadaInvocation, spawnProcess } from './process.js';
import { readAriadaScanJson } from './report.js';
import { serveRendererOutput } from './server.js';
import { isPathInside, normalizeRendererUrl } from './target.js';
import type { ElectronScanResult, ScanElectronRendererOptions } from './types.js';

const REPORT_FILE = 'scan.json';

function assertDisjointOutput(rendererRoot: string, outputDir: string): void {
  if (isPathInside(rendererRoot, outputDir) || isPathInside(outputDir, rendererRoot)) {
    throw new ElectronAriadaError('OUTPUT_INVALID', 'outputDir and the served renderer output must not contain one another', { rendererRoot, outputDir });
  }
}

export async function scanElectronRenderer(options: ScanElectronRendererOptions = {}): Promise<ElectronScanResult> {
  const settings = await resolveElectronSettings(options);
  await mkdir(settings.outputDir, { recursive: true });
  const outputDir = await realpath(settings.outputDir);
  if (!isPathInside(settings.projectRoot, outputDir)) {
    throw new ElectronAriadaError('PATH_OUTSIDE_PROJECT', 'outputDir resolves through a symlink outside the Electron project root');
  }
  if (settings.target.kind === 'path') {
    assertDisjointOutput(settings.target.rootDir, outputDir);
  }
  const reportPath = join(outputDir, REPORT_FILE);
  await rm(reportPath, { force: true });
  const server = settings.target.kind === 'path'
    ? await serveRendererOutput(settings.target)
    : undefined;
  const targetUrl = settings.target.kind === 'url' ? settings.target.url : server!.url;
  try {
    const invocation = options.invocation ?? resolveInstalledAriadaInvocation();
    const args = [
      'scan',
      targetUrl,
      '--format',
      'json',
      '--output-dir',
      outputDir,
      '--severity-threshold',
      settings.severityThreshold,
      '--browser',
      settings.browser,
      '--timeout-ms',
      String(settings.timeoutMs),
    ];
    const runner = options.runner ?? spawnProcess;
    const processResult = await runner(processRequest(invocation, args, settings.projectRoot, settings.timeoutMs + 15_000));
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
      throw new AriadaProcessError(`Ariada CLI failed with exit ${processResult.exitCode}: ${processResult.stderr.trim() || 'no stderr'}`, processResult);
    }
    const report = await readAriadaScanJson(reportPath);
    if (report.exitCode !== processResult.exitCode) {
      throw new ElectronAriadaError('ARIADA_REPORT_INVALID', `Ariada process exit ${processResult.exitCode} does not match report exit ${report.exitCode}`);
    }
    if (report.url !== normalizeRendererUrl(targetUrl)) {
      throw new ElectronAriadaError('ARIADA_REPORT_INVALID', 'Ariada report URL does not match the resolved renderer target', { expected: targetUrl, actual: report.url });
    }
    const result: ElectronScanResult = {
      passed: processResult.exitCode === 0,
      mode: settings.mode,
      cliExitCode: processResult.exitCode,
      findingCount: report.summary.total,
      severityCounts: report.summary.byImpact,
      targetKind: settings.target.kind,
      targetUrl,
      servedLocally: settings.target.kind === 'path',
      outputDir,
      reportPath,
      stdout: processResult.stdout,
      stderr: processResult.stderr,
      report,
    };
    if (settings.mode === 'gate' && !result.passed) throw new AriadaGateError(result);
    return result;
  }
  finally {
    await server?.close();
  }
}
