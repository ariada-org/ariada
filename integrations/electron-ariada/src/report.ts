// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { readFile } from 'node:fs/promises';

import { ElectronAriadaError } from './errors.js';

export const ARIADA_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';

export type AriadaSeverity = 'critical' | 'serious' | 'moderate' | 'minor';

export interface AriadaFinding {
  readonly ruleId: string;
  readonly severity: AriadaSeverity;
  readonly message: string;
  readonly [key: string]: unknown;
}

export interface AriadaReport {
  readonly scanId: string;
  readonly url: string;
  readonly findings: readonly AriadaFinding[] | Readonly<Record<string, readonly AriadaFinding[]>>;
  readonly [key: string]: unknown;
}

export interface AriadaScanEnvelope {
  readonly $schema: typeof ARIADA_SCAN_SCHEMA;
  readonly url: string;
  readonly scanId: string;
  readonly startedAt: string;
  readonly completedAt: string;
  readonly durationMs: number;
  readonly summary: {
    readonly total: number;
    readonly byImpact: Readonly<Record<AriadaSeverity, number>>;
  };
  readonly report: AriadaReport;
  readonly exitCode: 0 | 1;
}

function invalid(path: string, expectation: string): never {
  throw new ElectronAriadaError('ARIADA_REPORT_INVALID', `Invalid Ariada report at ${path}: ${expectation}`);
}

function objectAt(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return invalid(path, 'expected an object');
  }
  return value as Record<string, unknown>;
}

function stringAt(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    return invalid(path, 'expected a non-empty string');
  }
  return value;
}

function integerAt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return invalid(path, 'expected a non-negative safe integer');
  }
  return value;
}

function urlAt(value: unknown, path: string): string {
  const text = stringAt(value, path);
  try {
    const url = new URL(text);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return invalid(path, 'expected an http(s) URL');
    }
    return url.href;
  }
  catch {
    return invalid(path, 'expected a valid URL');
  }
}

function timestampAt(value: unknown, path: string): { text: string; milliseconds: number } {
  const text = stringAt(value, path);
  const milliseconds = Date.parse(text);
  if (!Number.isFinite(milliseconds)) return invalid(path, 'expected an ISO date-time');
  return { text, milliseconds };
}

function findingAt(value: unknown, path: string): AriadaFinding {
  const finding = objectAt(value, path);
  const severity = stringAt(finding['severity'], `${path}.severity`);
  if (severity !== 'critical' && severity !== 'serious' && severity !== 'moderate' && severity !== 'minor') {
    return invalid(`${path}.severity`, 'expected critical, serious, moderate, or minor');
  }
  stringAt(finding['ruleId'], `${path}.ruleId`);
  stringAt(finding['message'], `${path}.message`);
  return finding as AriadaFinding;
}

function findingsAt(value: unknown, path: string): readonly AriadaFinding[] | Readonly<Record<string, readonly AriadaFinding[]>> {
  if (Array.isArray(value)) {
    return value.map((finding, index) => findingAt(finding, `${path}[${index}]`));
  }
  const groups = objectAt(value, path);
  const parsed: Record<string, readonly AriadaFinding[]> = {};
  for (const [group, findings] of Object.entries(groups)) {
    if (!Array.isArray(findings)) return invalid(`${path}.${group}`, 'expected an array');
    parsed[group] = findings.map((finding, index) => findingAt(finding, `${path}.${group}[${index}]`));
  }
  return parsed;
}

export function flattenAriadaFindings(report: Pick<AriadaReport, 'findings'>): readonly AriadaFinding[] {
  return Array.isArray(report.findings)
    ? report.findings
    : Object.values(report.findings).flat();
}

function parsedJson(source: string): unknown {
  try {
    return JSON.parse(source);
  }
  catch (error) {
    throw new ElectronAriadaError('ARIADA_REPORT_INVALID', 'Ariada scan artifact is not valid JSON', { cause: error instanceof Error ? error.message : String(error) });
  }
}

function timingAt(envelope: Record<string, unknown>): {
  url: string;
  scanId: string;
  startedAt: { text: string; milliseconds: number };
  completedAt: { text: string; milliseconds: number };
  durationMs: number;
} {
  if (envelope['$schema'] !== ARIADA_SCAN_SCHEMA) {
    return invalid('$.$schema', `expected ${ARIADA_SCAN_SCHEMA}`);
  }
  const url = urlAt(envelope['url'], '$.url');
  const scanId = stringAt(envelope['scanId'], '$.scanId');
  const startedAt = timestampAt(envelope['startedAt'], '$.startedAt');
  const completedAt = timestampAt(envelope['completedAt'], '$.completedAt');
  const durationMs = integerAt(envelope['durationMs'], '$.durationMs');
  if (completedAt.milliseconds < startedAt.milliseconds) {
    return invalid('$.completedAt', 'must not precede startedAt');
  }
  if (Math.abs(completedAt.milliseconds - startedAt.milliseconds - durationMs) > 1) {
    return invalid('$.durationMs', 'must match completedAt minus startedAt');
  }
  return { url, scanId, startedAt, completedAt, durationMs };
}

function summaryAt(envelope: Record<string, unknown>): {
  total: number;
  byImpact: Readonly<Record<AriadaSeverity, number>>;
} {
  const summary = objectAt(envelope['summary'], '$.summary');
  const total = integerAt(summary['total'], '$.summary.total');
  const rawByImpact = objectAt(summary['byImpact'], '$.summary.byImpact');
  const byImpact = {
    critical: integerAt(rawByImpact['critical'], '$.summary.byImpact.critical'),
    serious: integerAt(rawByImpact['serious'], '$.summary.byImpact.serious'),
    moderate: integerAt(rawByImpact['moderate'], '$.summary.byImpact.moderate'),
    minor: integerAt(rawByImpact['minor'], '$.summary.byImpact.minor'),
  };
  if (Object.values(byImpact).reduce((sum, count) => sum + count, 0) !== total) {
    return invalid('$.summary', 'byImpact counts must sum to total');
  }
  return { total, byImpact };
}

function reportAt(envelope: Record<string, unknown>, url: string, scanId: string): AriadaReport {
  const rawReport = objectAt(envelope['report'], '$.report');
  const reportUrl = urlAt(rawReport['url'], '$.report.url');
  const reportScanId = stringAt(rawReport['scanId'], '$.report.scanId');
  if (reportUrl !== url) return invalid('$.report.url', 'must match envelope url');
  if (reportScanId !== scanId) return invalid('$.report.scanId', 'must match envelope scanId');
  const findings = findingsAt(rawReport['findings'], '$.report.findings');
  return {
    ...rawReport,
    scanId: reportScanId,
    url: reportUrl,
    findings,
  };
}

function countBySeverity(findings: readonly AriadaFinding[]): Record<AriadaSeverity, number> {
  const observed = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  for (const finding of findings) observed[finding.severity] += 1;
  return observed;
}

function assertFindingsMatchSummary(
  report: AriadaReport,
  total: number,
  byImpact: Readonly<Record<AriadaSeverity, number>>,
): void {
  const flatFindings = flattenAriadaFindings(report);
  if (flatFindings.length !== total) {
    return invalid('$.summary.total', 'must match findings count');
  }
  const observed = countBySeverity(flatFindings);
  for (const severity of Object.keys(observed) as AriadaSeverity[]) {
    if (observed[severity] !== byImpact[severity]) {
      return invalid(`$.summary.byImpact.${severity}`, 'must match findings');
    }
  }
}

function exitCodeAt(envelope: Record<string, unknown>, total: number): 0 | 1 {
  const exitCode = envelope['exitCode'];
  if (exitCode !== 0 && exitCode !== 1) return invalid('$.exitCode', 'expected 0 or 1');
  if (exitCode === 1 && total === 0) {
    return invalid('$.exitCode', 'exit 1 requires at least one finding');
  }
  return exitCode;
}

export function parseAriadaScanJson(source: string): AriadaScanEnvelope {
  const envelope = objectAt(parsedJson(source), '$');
  const timing = timingAt(envelope);
  const summary = summaryAt(envelope);
  const report = reportAt(envelope, timing.url, timing.scanId);
  assertFindingsMatchSummary(report, summary.total, summary.byImpact);
  const exitCode = exitCodeAt(envelope, summary.total);
  return {
    $schema: ARIADA_SCAN_SCHEMA,
    url: timing.url,
    scanId: timing.scanId,
    startedAt: timing.startedAt.text,
    completedAt: timing.completedAt.text,
    durationMs: timing.durationMs,
    summary,
    report,
    exitCode,
  };
}

export async function readAriadaScanJson(reportPath: string): Promise<AriadaScanEnvelope> {
  let source: string;
  try {
    source = await readFile(reportPath, 'utf8');
  }
  catch (error) {
    throw new ElectronAriadaError('ARIADA_REPORT_MISSING', `Ariada CLI did not produce ${reportPath}`, { cause: error instanceof Error ? error.message : String(error) });
  }
  return parseAriadaScanJson(source);
}
