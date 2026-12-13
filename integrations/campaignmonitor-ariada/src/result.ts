// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/result.js` and `dist/result.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { CampaignMonitorAriadaError } from './errors.js';
import { ARIADA_CLI_SCAN_SCHEMA, ARIADA_SEVERITIES } from './types.js';
import type { AriadaFinding, AriadaImpactCounts, AriadaScanExitCode, AriadaSeverity, CliScanV1 } from './types.js';

function invalid(path: string, expectation: string): never {
  throw new CampaignMonitorAriadaError('SCAN_ARTIFACT_INVALID', 'Invalid cli-scan.v1 artifact at ' + path + ': ' + expectation, { path, expectation });
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid(path, 'must be an object');
  }
  return value as Record<string, unknown>;
}

function stringValue(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.trim().length === 0)) {
    return invalid(path, allowEmpty ? 'must be a string' : 'must be a non-empty string');
  }
  return value;
}

function integer(value: unknown, path: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    return invalid(path, 'must be a non-negative safe integer');
  }
  return value as number;
}

function httpUrl(value: unknown, path: string): string {
  const raw = stringValue(value, path);
  let parsed: URL;
  try {
    parsed = new URL(raw);
  }
  catch {
    return invalid(path, 'must be an absolute HTTP(S) URL');
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username.length > 0 ||
    parsed.password.length > 0) {
    return invalid(path, 'must be an absolute HTTP(S) URL without credentials');
  }
  return raw;
}

function isoTimestamp(value: unknown, path: string): { readonly raw: string; readonly epochMs: number } {
  const raw = stringValue(value, path);
  const epochMs = Date.parse(raw);
  if (!Number.isFinite(epochMs) || new Date(epochMs).toISOString() !== raw) {
    return invalid(path, 'must be a canonical ISO-8601 timestamp');
  }
  return { raw, epochMs };
}

function severity(value: unknown, path: string): AriadaSeverity {
  if (typeof value !== 'string' || !ARIADA_SEVERITIES.includes(value as AriadaSeverity)) {
    return invalid(path, 'must be one of ' + ARIADA_SEVERITIES.join(', '));
  }
  return value as AriadaSeverity;
}

function finding(value: unknown, path: string): AriadaFinding {
  const source = record(value, path);
  return {
    ...source,
    ruleId: stringValue(source['ruleId'], path + '.ruleId'),
    severity: severity(source['severity'], path + '.severity'),
    message: stringValue(source['message'], path + '.message', true),
  };
}

function findings(value: unknown): {
  readonly parsed?: readonly AriadaFinding[] | Readonly<Record<string, readonly AriadaFinding[]>>;
  readonly flattened: readonly AriadaFinding[];
} {
  if (value === undefined) {
    return { flattened: [] };
  }
  if (Array.isArray(value)) {
    const parsed = value.map((item, index) => finding(item, '$.report.findings[' + index + ']'));
    return { parsed, flattened: parsed };
  }
  const source = record(value, '$.report.findings');
  const parsed: Record<string, readonly AriadaFinding[]> = {};
  const flattened: AriadaFinding[] = [];
  for (const [group, groupValue] of Object.entries(source)) {
    if (group.trim().length === 0 || !Array.isArray(groupValue)) {
      return invalid('$.report.findings.' + group, 'must be an array under a non-empty group name');
    }
    const groupFindings = groupValue.map((item, index) => finding(item, '$.report.findings.' + group + '[' + index + ']'));
    parsed[group] = groupFindings;
    flattened.push(...groupFindings);
  }
  return { parsed, flattened };
}

function optionalMatchingString(source: Record<string, unknown>, key: string, expected: string): string | undefined {
  const value = source[key];
  if (value === undefined) {
    return undefined;
  }
  const parsed = key === 'url'
    ? httpUrl(value, '$.report.' + key)
    : stringValue(value, '$.report.' + key);
  if (parsed !== expected) {
    return invalid('$.report.' + key, 'must equal top-level ' + key);
  }
  return parsed;
}

function impactCounts(value: unknown): AriadaImpactCounts {
  const source = record(value, '$.summary.byImpact');
  return {
    critical: integer(source['critical'], '$.summary.byImpact.critical'),
    serious: integer(source['serious'], '$.summary.byImpact.serious'),
    moderate: integer(source['moderate'], '$.summary.byImpact.moderate'),
    minor: integer(source['minor'], '$.summary.byImpact.minor'),
  };
}

function exitCode(value: unknown): AriadaScanExitCode {
  if (value !== 0 && value !== 1) {
    return invalid('$.exitCode', 'must be 0 (pass) or 1 (violations)');
  }
  return value;
}

export function parseCliScanV1(input: string | unknown): CliScanV1 {
  let decoded = input;
  if (typeof input === 'string') {
    try {
      decoded = JSON.parse(input);
    }
    catch {
      return invalid('$', 'must be valid JSON');
    }
  }
  const source = record(decoded, '$');
  if (source['$schema'] !== ARIADA_CLI_SCAN_SCHEMA) {
    return invalid('$.$schema', 'must equal ' + ARIADA_CLI_SCAN_SCHEMA);
  }
  const url = httpUrl(source['url'], '$.url');
  const scanId = stringValue(source['scanId'], '$.scanId');
  const startedAt = isoTimestamp(source['startedAt'], '$.startedAt');
  const completedAt = isoTimestamp(source['completedAt'], '$.completedAt');
  const durationMs = integer(source['durationMs'], '$.durationMs');
  if (completedAt.epochMs < startedAt.epochMs) {
    return invalid('$.completedAt', 'must not precede startedAt');
  }
  if (completedAt.epochMs - startedAt.epochMs !== durationMs) {
    return invalid('$.durationMs', 'must equal completedAt minus startedAt');
  }
  const summarySource = record(source['summary'], '$.summary');
  const total = integer(summarySource['total'], '$.summary.total');
  const byImpact = impactCounts(summarySource['byImpact']);
  const reportSource = record(source['report'], '$.report');
  const parsedFindings = findings(reportSource['findings']);
  if (parsedFindings.flattened.length !== total) {
    return invalid('$.summary.total', 'must equal the number of report findings');
  }
  const actualCounts = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  for (const item of parsedFindings.flattened) {
    actualCounts[item.severity] += 1;
  }
  for (const level of ARIADA_SEVERITIES) {
    if (byImpact[level] !== actualCounts[level]) {
      return invalid('$.summary.byImpact.' + level, 'must equal the report finding count');
    }
  }
  const reportScanId = optionalMatchingString(reportSource, 'scanId', scanId);
  const reportUrl = optionalMatchingString(reportSource, 'url', url);
  const parsedReport = {
    ...reportSource,
    ...(reportScanId === undefined ? {} : { scanId: reportScanId }),
    ...(reportUrl === undefined ? {} : { url: reportUrl }),
    ...(parsedFindings.parsed === undefined ? {} : { findings: parsedFindings.parsed }),
  };
  return {
    $schema: ARIADA_CLI_SCAN_SCHEMA,
    url,
    scanId,
    startedAt: startedAt.raw,
    completedAt: completedAt.raw,
    durationMs,
    summary: { total, byImpact },
    report: parsedReport,
    exitCode: exitCode(source['exitCode']),
  };
}
