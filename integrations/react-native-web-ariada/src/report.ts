// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import {
  ARIADA_SCAN_SCHEMA,
  type AriadaElementReference,
  type AriadaFinding,
  type AriadaImpactCounts,
  type AriadaRegulatoryReference,
  type AriadaScanReport,
  type Severity,
} from './types.js';

const SEVERITIES: readonly Severity[] = ['critical', 'serious', 'moderate', 'minor'];
const FRAMEWORKS: readonly AriadaRegulatoryReference['framework'][] = [
  'WCAG',
  'EN 301 549',
  'ADA',
  'EAA',
  'GDPR',
  'Section 508',
];

function objectAt(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function arrayAt(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path} must be an array`);
  return value;
}

function stringAt(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) {
    throw new Error(`${path} must be ${allowEmpty ? 'a string' : 'a non-empty string'}`);
  }
  return value;
}

function optionalStringAt(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : stringAt(value, path, true);
}

function nonNegativeIntegerAt(value: unknown, path: string): number {
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new Error(`${path} must be a non-negative integer`);
  }
  return value as number;
}

function nonNegativeNumberAt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${path} must be a non-negative finite number`);
  }
  return value;
}

function enumAt<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new Error(`${path} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function httpUrlAt(value: unknown, path: string): string {
  const raw = stringAt(value, path);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${path} must be a valid URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`${path} must use http or https`);
  }
  return raw;
}

function isoTimestampAt(value: unknown, path: string): string {
  const timestamp = stringAt(value, path);
  if (Number.isNaN(Date.parse(timestamp))) {
    throw new Error(`${path} must be an ISO-8601 timestamp`);
  }
  return timestamp;
}

function stringArrayAt(value: unknown, path: string): string[] {
  return arrayAt(value, path).map((item, index) => stringAt(item, `${path}[${index}]`, true));
}

function parseElement(value: unknown, path: string): AriadaElementReference {
  const input = objectAt(value, path);
  const element: AriadaElementReference = {
    selector: stringAt(input['selector'], `${path}.selector`, true),
  };
  if (input['backendNodeId'] !== undefined) {
    element.backendNodeId = nonNegativeIntegerAt(input['backendNodeId'], `${path}.backendNodeId`);
  }
  const role = optionalStringAt(input['role'], `${path}.role`);
  if (role !== undefined) element.role = role;
  const name = optionalStringAt(input['name'], `${path}.name`);
  if (name !== undefined) element.name = name;
  return element;
}

function parseRegulatoryReferences(value: unknown, path: string): AriadaRegulatoryReference[] {
  return arrayAt(value, path).map((item, index) => {
    const reference = objectAt(item, `${path}[${index}]`);
    return {
      framework: enumAt(reference['framework'], FRAMEWORKS, `${path}[${index}].framework`),
      code: stringAt(reference['code'], `${path}[${index}].code`),
    };
  });
}

function parseFinding(value: unknown, path: string): AriadaFinding {
  const input = objectAt(value, path);
  const finding: AriadaFinding = {
    id: stringAt(input['id'], `${path}.id`),
    scanId: stringAt(input['scanId'], `${path}.scanId`),
    domain: stringAt(input['domain'], `${path}.domain`),
    ruleId: stringAt(input['ruleId'], `${path}.ruleId`),
    severity: enumAt(input['severity'], SEVERITIES, `${path}.severity`),
    element: parseElement(input['element'], `${path}.element`),
    message: stringAt(input['message'], `${path}.message`),
  };
  const criterion = optionalStringAt(input['criterion'], `${path}.criterion`);
  if (criterion !== undefined) finding.criterion = criterion;
  if (input['wcagMapping'] !== undefined) {
    finding.wcagMapping = stringArrayAt(input['wcagMapping'], `${path}.wcagMapping`);
  }
  if (input['regulatoryMapping'] !== undefined) {
    finding.regulatoryMapping = parseRegulatoryReferences(
      input['regulatoryMapping'],
      `${path}.regulatoryMapping`,
    );
  }
  const fingerprint = optionalStringAt(input['fingerprint'], `${path}.fingerprint`);
  if (fingerprint !== undefined) finding.fingerprint = fingerprint;
  if (input['confidence'] !== undefined) {
    const confidence = nonNegativeNumberAt(input['confidence'], `${path}.confidence`);
    if (confidence > 1) throw new Error(`${path}.confidence must be at most 1`);
    finding.confidence = confidence;
  }
  return finding;
}

function parseFindings(report: Record<string, unknown>): AriadaFinding[] {
  const value = report['findings'];
  if (Array.isArray(value)) {
    return value.map((item, index) => parseFinding(item, `$.report.findings[${index}]`));
  }
  const groups = objectAt(value, '$.report.findings');
  const findings: AriadaFinding[] = [];
  for (const [group, groupValue] of Object.entries(groups)) {
    if (group.length === 0) throw new Error('$.report.findings keys must be non-empty');
    const entries = arrayAt(groupValue, `$.report.findings.${group}`);
    entries.forEach((item, index) => {
      findings.push(parseFinding(item, `$.report.findings.${group}[${index}]`));
    });
  }
  return findings;
}

function parseImpactCounts(value: unknown): AriadaImpactCounts {
  const input = objectAt(value, '$.summary.byImpact');
  return {
    critical: nonNegativeIntegerAt(input['critical'], '$.summary.byImpact.critical'),
    serious: nonNegativeIntegerAt(input['serious'], '$.summary.byImpact.serious'),
    moderate: nonNegativeIntegerAt(input['moderate'], '$.summary.byImpact.moderate'),
    minor: nonNegativeIntegerAt(input['minor'], '$.summary.byImpact.minor'),
  };
}

function countFindings(findings: readonly AriadaFinding[]): AriadaImpactCounts {
  const counts: AriadaImpactCounts = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

function parseJsonText(source: string): unknown {
  try {
    return JSON.parse(source);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Ariada scan JSON is invalid: ${message}`);
  }
}

function assertCompletionNotBeforeStart(startedAt: string, completedAt: string): void {
  if (Date.parse(completedAt) < Date.parse(startedAt)) {
    throw new Error('$.completedAt must not precede $.startedAt');
  }
}

function assertEnvelopeScanIdMatches(
  envelope: Record<string, unknown>,
  reportScanId: string,
): void {
  const envelopeScanId = optionalStringAt(envelope['scanId'], '$.scanId');
  if (envelopeScanId !== undefined && envelopeScanId !== reportScanId) {
    throw new Error('$.scanId must match $.report.scanId');
  }
}

function assertSummaryMatchesFindings(
  findings: readonly AriadaFinding[],
  total: number,
  byImpact: AriadaImpactCounts,
): void {
  if (findings.length !== total) {
    throw new Error('$.summary.total must match the number of report findings');
  }
  const actualCounts = countFindings(findings);
  for (const severity of SEVERITIES) {
    if (actualCounts[severity] !== byImpact[severity]) {
      throw new Error(`$.summary.byImpact.${severity} must match report findings`);
    }
  }
}

function assertFindingScanIdsMatch(
  findings: readonly AriadaFinding[],
  reportScanId: string,
): void {
  for (const [index, finding] of findings.entries()) {
    if (finding.scanId !== reportScanId) {
      throw new Error(`normalized finding ${index} scanId must match $.report.scanId`);
    }
  }
}

function parseExitCode(value: unknown, findings: readonly AriadaFinding[]): 0 | 1 {
  if (value !== 0 && value !== 1) {
    throw new Error('$.exitCode must be 0 or 1');
  }
  if (value === 1 && findings.length === 0) {
    throw new Error('$.exitCode cannot be 1 when no findings exist');
  }
  return value as 0 | 1;
}

export function parseAriadaScanJson(source: string): AriadaScanReport {
  const envelope = objectAt(parseJsonText(source), '$');
  if (envelope['$schema'] !== ARIADA_SCAN_SCHEMA) {
    throw new Error(`$.$schema must equal ${ARIADA_SCAN_SCHEMA}`);
  }
  const url = httpUrlAt(envelope['url'], '$.url');
  const startedAt = isoTimestampAt(envelope['startedAt'], '$.startedAt');
  const completedAt = isoTimestampAt(envelope['completedAt'], '$.completedAt');
  assertCompletionNotBeforeStart(startedAt, completedAt);
  const durationMs = nonNegativeNumberAt(envelope['durationMs'], '$.durationMs');
  const summary = objectAt(envelope['summary'], '$.summary');
  const total = nonNegativeIntegerAt(summary['total'], '$.summary.total');
  const byImpact = parseImpactCounts(summary['byImpact']);
  const report = objectAt(envelope['report'], '$.report');
  const reportScanId = stringAt(report['scanId'], '$.report.scanId');
  assertEnvelopeScanIdMatches(envelope, reportScanId);
  const reportUrl = httpUrlAt(report['url'], '$.report.url');
  if (reportUrl !== url) throw new Error('$.report.url must match $.url');
  const findings = parseFindings(report);
  assertSummaryMatchesFindings(findings, total, byImpact);
  assertFindingScanIdsMatch(findings, reportScanId);
  const exitCode = parseExitCode(envelope['exitCode'], findings);
  return {
    $schema: ARIADA_SCAN_SCHEMA,
    url,
    scanId: reportScanId,
    startedAt,
    completedAt,
    durationMs,
    summary: { total, byImpact },
    report,
    findings,
    exitCode,
  };
}
