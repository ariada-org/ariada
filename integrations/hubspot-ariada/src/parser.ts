// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/parser.js` and `dist/parser.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { AriadaScanParseError } from './errors.js';
import { ARIADA_CLI_SCHEMA, ARIADA_IMPACTS, type AriadaFinding, type AriadaImpact, type AriadaImpactCounts, type AriadaSummary, type ParsedAriadaScan } from './types.js';

const IMPACT_SET = new Set(ARIADA_IMPACTS);

function invalid(path: string, detail: string): never {
  throw new AriadaScanParseError(path, detail);
}

function expectObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid(path, 'must be an object');
  }
  return value as Record<string, unknown>;
}

function expectExactKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[], path: string): void {
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      invalid(`${path}.${key}`, 'is not defined by cli-scan.v1');
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) {
      invalid(path, `is missing required field ${key}`);
    }
  }
}

function expectString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    return invalid(path, 'must be a string');
  }
  return value;
}

function expectNonEmptyString(value: unknown, path: string, maxLength: number = 4096): string {
  const text = expectString(value, path);
  if (text.length === 0 || text.trim() !== text) {
    return invalid(path, 'must be a non-empty string without surrounding whitespace');
  }
  if (text.length > maxLength) {
    return invalid(path, `must be no longer than ${maxLength} characters`);
  }
  return text;
}

function expectOptionalString(source: Record<string, unknown>, key: string, path: string, maxLength: number = 4096): string | undefined {
  const value = source[key];
  return value === undefined ? undefined : expectNonEmptyString(value, path, maxLength);
}

function expectInteger(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return invalid(path, 'must be a non-negative safe integer');
  }
  return value;
}

function expectHttpUrl(value: unknown, path: string): string {
  const text = expectNonEmptyString(value, path, 2048);
  let parsed: URL;
  try {
    parsed = new URL(text);
  }
  catch {
    return invalid(path, 'must be an absolute HTTP or HTTPS URL');
  }
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.username !== '' ||
    parsed.password !== '') {
    return invalid(path, 'must be an HTTP or HTTPS URL without credentials');
  }
  return text;
}

function expectTimestamp(value: unknown, path: string): { text: string; epoch: number } {
  const text = expectNonEmptyString(value, path, 64);
  const epoch = Date.parse(text);
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString() !== text) {
    return invalid(path, 'must be a canonical ISO-8601 UTC timestamp');
  }
  return { text, epoch };
}

function expectImpact(value: unknown, path: string): AriadaImpact {
  if (typeof value !== 'string' || !IMPACT_SET.has(value as AriadaImpact)) {
    return invalid(path, `must be one of ${ARIADA_IMPACTS.join(', ')}`);
  }
  return value as AriadaImpact;
}

function parseFinding(value: unknown, path: string, mappedDomain?: string): AriadaFinding {
  const source = expectObject(value, path);
  const ruleId = expectNonEmptyString(source['ruleId'], `${path}.ruleId`, 256);
  const severity = expectImpact(source['severity'], `${path}.severity`);
  const message = expectString(source['message'], `${path}.message`);
  if (message.length > 8192) {
    invalid(`${path}.message`, 'must be no longer than 8192 characters');
  }
  const explicitDomain = expectOptionalString(source, 'domain', `${path}.domain`, 128);
  if (mappedDomain !== undefined && explicitDomain !== undefined && explicitDomain !== mappedDomain) {
    invalid(`${path}.domain`, `must match findings map domain ${mappedDomain}`);
  }
  const domain = explicitDomain ?? mappedDomain;
  let selector: string | undefined;
  if (source['element'] !== undefined) {
    const element = expectObject(source['element'], `${path}.element`);
    selector = expectOptionalString(element, 'selector', `${path}.element.selector`, 2048);
  }
  return {
    ruleId,
    severity,
    message,
    ...(domain === undefined ? {} : { domain }),
    ...(selector === undefined ? {} : { selector }),
  };
}

function parseFindings(value: unknown, path: string): AriadaFinding[] {
  if (Array.isArray(value)) {
    return value.map((finding, index) => parseFinding(finding, `${path}[${index}]`));
  }
  const source = expectObject(value, path);
  const findings: AriadaFinding[] = [];
  for (const [domain, domainFindings] of Object.entries(source)) {
    if (domain.length === 0 || domain.trim() !== domain || domain.length > 128) {
      invalid(path, 'domain keys must be non-empty, unpadded, and at most 128 characters');
    }
    if (!Array.isArray(domainFindings)) {
      invalid(`${path}.${domain}`, 'must be an array');
    }
    for (const [index, finding] of domainFindings.entries()) {
      findings.push(parseFinding(finding, `${path}.${domain}[${index}]`, domain));
    }
  }
  return findings;
}

function parseImpactCounts(value: unknown, path: string): AriadaImpactCounts {
  const source = expectObject(value, path);
  expectExactKeys(source, ARIADA_IMPACTS, [], path);
  return {
    critical: expectInteger(source['critical'], `${path}.critical`),
    serious: expectInteger(source['serious'], `${path}.serious`),
    moderate: expectInteger(source['moderate'], `${path}.moderate`),
    minor: expectInteger(source['minor'], `${path}.minor`),
  };
}

function parseSummary(value: unknown): AriadaSummary {
  const source = expectObject(value, '$.summary');
  expectExactKeys(source, ['total', 'byImpact'], [], '$.summary');
  return {
    total: expectInteger(source['total'], '$.summary.total'),
    byImpact: parseImpactCounts(source['byImpact'], '$.summary.byImpact'),
  };
}

function countFindings(findings: readonly AriadaFinding[]): AriadaImpactCounts {
  const counts: Record<AriadaImpact, number> = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  for (const finding of findings) {
    counts[finding.severity] += 1;
  }
  return counts;
}

function checkCliSchema(source: Record<string, unknown>): void {
  if (source['$schema'] !== ARIADA_CLI_SCHEMA) {
    invalid('$.$schema', `must equal ${ARIADA_CLI_SCHEMA}`);
  }
}

function parseTiming(source: Record<string, unknown>): { startedAt: { text: string; epoch: number }; completedAt: { text: string; epoch: number }; durationMs: number } {
  const startedAt = expectTimestamp(source['startedAt'], '$.startedAt');
  const completedAt = expectTimestamp(source['completedAt'], '$.completedAt');
  const durationMs = expectInteger(source['durationMs'], '$.durationMs');
  const elapsed = completedAt.epoch - startedAt.epoch;
  if (elapsed < 0) {
    invalid('$.completedAt', 'must not precede $.startedAt');
  }
  if (durationMs !== elapsed) {
    invalid('$.durationMs', `must equal timestamp interval ${elapsed}`);
  }
  return { startedAt, completedAt, durationMs };
}

function parseReportSection(source: Record<string, unknown>, url: string, topScanId: string | undefined): { findings: AriadaFinding[]; report: Record<string, unknown>; reportScanId: string | undefined } {
  const report = expectObject(source['report'], '$.report');
  if (!Object.hasOwn(report, 'findings')) {
    invalid('$.report', 'is missing required field findings');
  }
  const findings = parseFindings(report['findings'], '$.report.findings');
  const reportUrl = report['url'] === undefined ? undefined : expectHttpUrl(report['url'], '$.report.url');
  if (reportUrl !== undefined && reportUrl !== url) {
    invalid('$.report.url', 'must match $.url');
  }
  const reportScanId = expectOptionalString(report, 'scanId', '$.report.scanId', 256);
  if (topScanId !== undefined && reportScanId !== undefined && topScanId !== reportScanId) {
    invalid('$.report.scanId', 'must match $.scanId');
  }
  return { findings, report, reportScanId };
}

function checkSummaryAgainstFindings(summary: AriadaSummary, findings: readonly AriadaFinding[]): void {
  if (summary.total !== findings.length) {
    invalid('$.summary.total', `must equal the ${findings.length} report findings`);
  }
  const actualCounts = countFindings(findings);
  for (const impact of ARIADA_IMPACTS) {
    if (summary.byImpact[impact] !== actualCounts[impact]) {
      invalid(`$.summary.byImpact.${impact}`, `must equal the ${actualCounts[impact]} report findings with that impact`);
    }
  }
}

function parseExitCode(source: Record<string, unknown>, findings: readonly AriadaFinding[]): 0 | 1 {
  if (source['exitCode'] !== 0 && source['exitCode'] !== 1) {
    invalid('$.exitCode', 'must be 0 (pass) or 1 (violations)');
  }
  const exitCode = source['exitCode'] as 0 | 1;
  if (exitCode === 1 && findings.length === 0) {
    invalid('$.exitCode', '1 requires at least one report finding');
  }
  return exitCode;
}

export function parseAriadaCliResult(value: unknown): ParsedAriadaScan {
  const source = expectObject(value, '$');
  expectExactKeys(source, ['$schema', 'url', 'startedAt', 'completedAt', 'durationMs', 'summary', 'report', 'exitCode'], ['scanId'], '$');
  checkCliSchema(source);
  const url = expectHttpUrl(source['url'], '$.url');
  const topScanId = expectOptionalString(source, 'scanId', '$.scanId', 256);
  const { startedAt, completedAt, durationMs } = parseTiming(source);
  const summary = parseSummary(source['summary']);
  const { findings, report, reportScanId } = parseReportSection(source, url, topScanId);
  checkSummaryAgainstFindings(summary, findings);
  const exitCode = parseExitCode(source, findings);
  const scanId = topScanId ?? reportScanId;
  return {
    schema: ARIADA_CLI_SCHEMA,
    url,
    startedAt: startedAt.text,
    completedAt: completedAt.text,
    durationMs,
    summary,
    findings,
    report,
    exitCode,
    gate: exitCode === 0 ? 'pass' : 'fail',
    raw: source,
    ...(scanId === undefined ? {} : { scanId }),
  };
}

export function parseAriadaCliJson(json: string): ParsedAriadaScan {
  if (json.trim().length === 0) {
    invalid('$', 'JSON text must not be empty');
  }
  let value: unknown;
  try {
    value = JSON.parse(json);
  }
  catch (error) {
    const detail = error instanceof Error ? error.message : 'unknown JSON parser error';
    invalid('$', `must be valid JSON (${detail})`);
  }
  return parseAriadaCliResult(value);
}
