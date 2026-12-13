// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/integration.js` and `dist/integration.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import { loadCordovaAriadaConfig, readCordovaContentEntry, resolveCordovaSettings } from './config.js';
import { AriadaGateError, AriadaProcessError, CordovaAriadaError } from './errors.js';
import { processRequest, resolveInstalledAriadaInvocation, spawnProcess } from './process.js';
import { countBySeverity, flattenAriadaFindings, readAriadaSingleScan } from './report.js';
import { serveCordovaBundle } from './server.js';
import type { CordovaScanResult, ScanCordovaOptions } from './types.js';

const REPORT_FILE = 'multi-domain-report.json';
const SCAN_FILE = 'scan.json';

function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate);
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

async function assertRealOutputContainment(projectRoot: string, wwwDir: string, reportDir: string): Promise<void> {
  await mkdir(reportDir, { recursive: true });
  let realProject: string;
  let realWww: string;
  let realReport: string;
  try {
    [realProject, realWww, realReport] = await Promise.all([
      realpath(projectRoot),
      realpath(wwwDir),
      realpath(reportDir),
    ]);
  }
  catch (error) {
    throw new CordovaAriadaError('WWW_NOT_FOUND', `Cannot resolve Cordova output paths`, {
      cause: error,
    });
  }
  if (!isInside(realProject, realWww) || !isInside(realProject, realReport)) {
    throw new CordovaAriadaError('PATH_OUTSIDE_PROJECT', 'Resolved wwwDir and reportDir must remain inside the Cordova project');
  }
  if (isInside(realWww, realReport)) {
    throw new CordovaAriadaError('CONFIG_INVALID', 'reportDir must not be inside the served wwwDir');
  }
}

export async function scanCordovaBundle(options: ScanCordovaOptions): Promise<CordovaScanResult> {
  const projectRoot = resolve(options.projectRoot);
  const config = await loadCordovaAriadaConfig(projectRoot, options.configPath);
  const cordovaEntry = await readCordovaContentEntry(projectRoot);
  const settings = resolveCordovaSettings(projectRoot, config, options, cordovaEntry);
  await assertRealOutputContainment(settings.projectRoot, settings.wwwDir, settings.reportDir);
  if (settings.domains.length !== 1 || settings.domains[0] !== 'accessibility') {
    throw new CordovaAriadaError('CONFIG_INVALID', '@ariada-org/cli 0.1.0 supports the accessibility domain only');
  }
  const reportPath = join(settings.reportDir, REPORT_FILE);
  const scanPath = join(settings.reportDir, SCAN_FILE);
  await Promise.all([rm(reportPath, { force: true }), rm(scanPath, { force: true })]);
  const server = await serveCordovaBundle(settings.wwwDir, settings.entry);
  try {
    const invocation = options.invocation ?? resolveInstalledAriadaInvocation(projectRoot);
    const args = [
      'scan',
      server.url,
      '--format',
      'json',
      '--output-dir',
      settings.reportDir,
      '--severity-threshold',
      settings.severityThreshold,
      '--browser',
      settings.browser,
      '--timeout-ms',
      String(settings.timeoutMs),
    ];
    const runner = options.runner ?? spawnProcess;
    const processResult = await runner(processRequest(invocation, args, projectRoot, settings.timeoutMs + 15_000));
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
      throw new AriadaProcessError(`Ariada CLI failed with exit ${processResult.exitCode}: ${processResult.stderr.trim() || 'no stderr'}`, processResult);
    }
    const scan = await readAriadaSingleScan(scanPath, server.url);
    if (scan.exitCode !== processResult.exitCode) {
      throw new CordovaAriadaError('ARIADA_REPORT_INVALID', `Ariada process exit ${processResult.exitCode} disagrees with scan.json exitCode ${scan.exitCode}`);
    }
    const report = scan.report;
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    const findings = flattenAriadaFindings(report);
    if (processResult.exitCode === 1 && findings.length === 0) {
      throw new CordovaAriadaError('ARIADA_REPORT_INVALID', 'Ariada exited with violations but its report contains no findings');
    }
    const result: CordovaScanResult = {
      passed: processResult.exitCode === 0,
      mode: settings.mode,
      cliExitCode: processResult.exitCode as 0 | 1,
      findingCount: findings.length,
      severityCounts: countBySeverity(findings),
      url: server.url,
      wwwDir: settings.wwwDir,
      reportPath,
      stdout: processResult.stdout,
      stderr: processResult.stderr,
      report,
    };
    if (settings.mode === 'gate' && !result.passed)
      throw new AriadaGateError(result);
    return result;
  }
  finally {
    await server.close();
  }
}
