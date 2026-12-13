// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { SEVERITIES, type Severity } from './config.js';

export interface AriadaFinding {
  readonly id: string;
  readonly scanId: string;
  readonly domain: string;
  readonly ruleId: string;
  readonly severity: Severity;
  readonly element: Readonly<{
    selector: string;
    [key: string]: unknown;
  }>;
  readonly message: string;
  readonly [key: string]: unknown;
}

export interface AriadaInteraction {
  readonly id: string;
  readonly type: 'conflict' | 'synergy';
  readonly domains: readonly string[];
  readonly elementKey: string;
  readonly predictedEffect: string;
  readonly confidence: number;
}

export interface AriadaSystemicIssue {
  readonly domain: string;
  readonly ruleId: string;
  readonly affectedSites: readonly string[];
}

export interface AriadaDivergence {
  readonly domain: string;
  readonly ruleId: string;
  readonly failingSites: readonly string[];
  readonly passingSites: readonly string[];
}

export interface AriadaReport {
  readonly sites: readonly string[];
  readonly domains: readonly string[];
  readonly grid: Readonly<Record<string, Readonly<Record<string, readonly AriadaFinding[]>>>>;
  readonly interactions: readonly AriadaInteraction[];
  readonly crossSite: Readonly<{
    systemic: readonly AriadaSystemicIssue[];
    divergence: readonly AriadaDivergence[];
  }>;
  readonly aggregateFindings?: readonly AriadaFinding[];
}

export interface LocatedFinding {
  readonly site: string | null;
  readonly domain: string;
  readonly finding: AriadaFinding;
}

export interface ReportSummary {
  readonly totalFindings: number;
  readonly severityCounts: Readonly<Record<Severity, number>>;
  readonly threshold: Severity;
  readonly blockingFindings: number;
  readonly passed: boolean;
}

export class AriadaReportError extends Error {
  override readonly name = 'AriadaReportError';
}

const ROOT_KEYS = new Set([
  'sites',
  'domains',
  'grid',
  'interactions',
  'crossSite',
  'aggregateFindings',
]);
const REQUIRED_ROOT_KEYS = ['sites', 'domains', 'grid', 'interactions', 'crossSite'];
const SEVERITY_RANK: Record<Severity, number> = {
  minor: 1,
  moderate: 2,
  serious: 3,
  critical: 4,
};

export function parseAriadaReport(json: string): AriadaReport {
  let value: AriadaReport;
  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new AriadaReportError(`Ariada report is not strict JSON: ${message(error)}`);
  }
  const root = record(value, '$');
  exactKeys(root, ROOT_KEYS, REQUIRED_ROOT_KEYS, '$');
  const sites = uniqueStrings(root['sites'], '$.sites', true);
  const domains = uniqueStrings(root['domains'], '$.domains', true);
  const siteSet = new Set(sites);
  const domainSet = new Set(domains);
  const grid = record(root['grid'], '$.grid');
  exactMapKeys(grid, siteSet, '$.grid');
  for (const site of sites) {
    const siteGrid = record(grid[site], `$.grid[${JSON.stringify(site)}]`);
    exactMapKeys(siteGrid, domainSet, `$.grid[${JSON.stringify(site)}]`);
    for (const domain of domains) {
      const findings = array(
        siteGrid[domain],
        `$.grid[${JSON.stringify(site)}][${JSON.stringify(domain)}]`,
      );
      findings.forEach((finding, index) => {
        validateFinding(
          finding,
          `$.grid[${JSON.stringify(site)}][${JSON.stringify(domain)}][${index}]`,
          domainSet,
          domain,
        );
      });
    }
  }
  const interactions = array(root['interactions'], '$.interactions');
  interactions.forEach((entry, index) =>
    validateInteraction(entry, `$.interactions[${index}]`, domainSet),
  );
  const crossSite = record(root['crossSite'], '$.crossSite');
  exactKeys(crossSite, new Set(['systemic', 'divergence']), ['systemic', 'divergence'], '$.crossSite');
  array(crossSite['systemic'], '$.crossSite.systemic').forEach((entry, index) => {
    const path = `$.crossSite.systemic[${index}]`;
    const issue = record(entry, path);
    exactKeys(
      issue,
      new Set(['domain', 'ruleId', 'affectedSites']),
      ['domain', 'ruleId', 'affectedSites'],
      path,
    );
    requireKnownString(issue['domain'], `${path}.domain`, domainSet);
    nonEmptyString(issue['ruleId'], `${path}.ruleId`);
    knownStrings(issue['affectedSites'], `${path}.affectedSites`, siteSet);
  });
  array(crossSite['divergence'], '$.crossSite.divergence').forEach((entry, index) => {
    const path = `$.crossSite.divergence[${index}]`;
    const issue = record(entry, path);
    exactKeys(
      issue,
      new Set(['domain', 'ruleId', 'failingSites', 'passingSites']),
      ['domain', 'ruleId', 'failingSites', 'passingSites'],
      path,
    );
    requireKnownString(issue['domain'], `${path}.domain`, domainSet);
    nonEmptyString(issue['ruleId'], `${path}.ruleId`);
    knownStrings(issue['failingSites'], `${path}.failingSites`, siteSet);
    knownStrings(issue['passingSites'], `${path}.passingSites`, siteSet);
  });
  if (root['aggregateFindings'] !== undefined) {
    array(root['aggregateFindings'], '$.aggregateFindings').forEach((finding, index) => {
      validateFinding(finding, `$.aggregateFindings[${index}]`, domainSet);
    });
  }
  return value;
}

export function parseAriadaCliScan(json: string): AriadaReport {
  const root = record(parseCliScanJson(json), '$');
  const header = validateCliScanHeader(root);
  const expectation = validateCliScanSummary(root);
  const legacyReport = validateLegacyReportHeader(root, header);
  const { rawFindings, rawConflicts } = collectLegacyFindings(legacyReport);
  const domains = collectLegacyDomains(rawFindings, rawConflicts);
  rawFindings.forEach((finding, index) =>
    validateFinding(finding, `$.report.findings.flattened[${index}]`, domains),
  );
  rawConflicts.forEach((finding, index) =>
    validateFinding(finding, `$.report.conflicts[${index}]`, domains),
  );
  assertCliScanSummaryCounts(expectation, rawFindings);
  validateLegacyStats(legacyReport);
  return buildNormalizedCliScanReport(header.url, domains, rawFindings, rawConflicts);
}

function parseCliScanJson(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch (error) {
    throw new AriadaReportError(`Ariada CLI scan is not strict JSON: ${message(error)}`);
  }
}

interface CliScanHeader {
  readonly url: string;
  readonly scanId: string;
}

function validateCliScanHeader(root: Record<string, unknown>): CliScanHeader {
  exactKeys(
    root,
    new Set([
      '$schema',
      'url',
      'scanId',
      'startedAt',
      'completedAt',
      'durationMs',
      'summary',
      'report',
      'exitCode',
    ]),
    [
      '$schema',
      'url',
      'scanId',
      'startedAt',
      'completedAt',
      'durationMs',
      'summary',
      'report',
      'exitCode',
    ],
    '$',
  );
  if (root['$schema'] !== 'https://ariada.org/schemas/cli-scan.v1.json') {
    throw new AriadaReportError('$.$schema must identify cli-scan.v1');
  }
  const url = absoluteHttpUrl(root['url'], '$.url');
  const scanId = nonEmptyString(root['scanId'], '$.scanId');
  isoDate(root['startedAt'], '$.startedAt');
  isoDate(root['completedAt'], '$.completedAt');
  finiteNumber(root['durationMs'], '$.durationMs', 0);
  const exitCode = root['exitCode'];
  if (exitCode !== 0 && exitCode !== 1) throw new AriadaReportError('$.exitCode must be 0 or 1');
  return { url, scanId };
}

interface CliScanSummaryExpectation {
  readonly expectedTotal: number;
  readonly expectedCounts: Readonly<Record<Severity, number>>;
}

function validateCliScanSummary(root: Record<string, unknown>): CliScanSummaryExpectation {
  const summary = record(root['summary'], '$.summary');
  exactKeys(summary, new Set(['total', 'byImpact']), ['total', 'byImpact'], '$.summary');
  const expectedTotal = integer(summary['total'], '$.summary.total', 0);
  const byImpact = record(summary['byImpact'], '$.summary.byImpact');
  exactKeys(byImpact, new Set(SEVERITIES), SEVERITIES, '$.summary.byImpact');
  const expectedCounts: Record<Severity, number> = {
    minor: integer(byImpact['minor'], '$.summary.byImpact.minor', 0),
    moderate: integer(byImpact['moderate'], '$.summary.byImpact.moderate', 0),
    serious: integer(byImpact['serious'], '$.summary.byImpact.serious', 0),
    critical: integer(byImpact['critical'], '$.summary.byImpact.critical', 0),
  };
  return { expectedTotal, expectedCounts };
}

function validateLegacyReportHeader(
  root: Record<string, unknown>,
  header: CliScanHeader,
): Record<string, unknown> {
  const legacyReport = record(root['report'], '$.report');
  exactKeys(
    legacyReport,
    new Set(['scanId', 'url', 'timestamp', 'snapshot', 'findings', 'conflicts', 'stats']),
    ['scanId', 'url', 'timestamp', 'snapshot', 'findings', 'conflicts', 'stats'],
    '$.report',
  );
  if (nonEmptyString(legacyReport['scanId'], '$.report.scanId') !== header.scanId) {
    throw new AriadaReportError('$.report.scanId must match $.scanId');
  }
  if (absoluteHttpUrl(legacyReport['url'], '$.report.url') !== header.url) {
    throw new AriadaReportError('$.report.url must match $.url');
  }
  finiteNumber(legacyReport['timestamp'], '$.report.timestamp', 0);
  record(legacyReport['snapshot'], '$.report.snapshot');
  return legacyReport;
}

interface LegacyScanFindings {
  readonly rawFindings: AriadaFinding[];
  readonly rawConflicts: unknown[];
}

function collectLegacyFindings(
  legacyReport: Record<string, unknown>,
): LegacyScanFindings {
  const findingsRecord = record(legacyReport['findings'], '$.report.findings');
  const rawFindings: AriadaFinding[] = [];
  for (const [key, findings] of Object.entries(findingsRecord)) {
    if (key.trim() === '')
      throw new AriadaReportError('$.report.findings keys must be non-empty');
    rawFindings.push(
      ...(array(findings, `$.report.findings[${JSON.stringify(key)}]`) as AriadaFinding[]),
    );
  }
  const rawConflicts = array(legacyReport['conflicts'], '$.report.conflicts');
  return { rawFindings, rawConflicts };
}

function collectLegacyDomains(
  rawFindings: readonly AriadaFinding[],
  rawConflicts: readonly unknown[],
): Set<string> {
  const domains = new Set<string>();
  for (const [index, finding] of [...rawFindings, ...rawConflicts].entries()) {
    const item = record(finding, `$.report.allFindings[${index}]`);
    domains.add(nonEmptyString(item['domain'], `$.report.allFindings[${index}].domain`));
  }
  if (domains.size === 0) domains.add('accessibility');
  return domains;
}

function assertCliScanSummaryCounts(
  expectation: CliScanSummaryExpectation,
  rawFindings: readonly AriadaFinding[],
): void {
  const actualCounts: Record<Severity, number> = { minor: 0, moderate: 0, serious: 0, critical: 0 };
  for (const finding of rawFindings) {
    const severity = finding.severity;
    actualCounts[severity] += 1;
  }
  if (expectation.expectedTotal !== rawFindings.length) {
    throw new AriadaReportError(
      `$.summary.total must equal parsed finding count ${rawFindings.length}`,
    );
  }
  for (const severity of SEVERITIES) {
    if (expectation.expectedCounts[severity] !== actualCounts[severity]) {
      throw new AriadaReportError(
        `$.summary.byImpact.${severity} must equal parsed count ${actualCounts[severity]}`,
      );
    }
  }
}

function validateLegacyStats(legacyReport: Record<string, unknown>): void {
  const stats = record(legacyReport['stats'], '$.report.stats');
  exactKeys(
    stats,
    new Set(['totalViolations', 'durationMs', 'analyzersRun', 'elementsScanned']),
    ['totalViolations', 'durationMs', 'analyzersRun', 'elementsScanned'],
    '$.report.stats',
  );
  integer(stats['totalViolations'], '$.report.stats.totalViolations', 0);
  finiteNumber(stats['durationMs'], '$.report.stats.durationMs', 0);
  uniqueStrings(stats['analyzersRun'], '$.report.stats.analyzersRun', false);
  integer(stats['elementsScanned'], '$.report.stats.elementsScanned', 0);
}

function buildNormalizedCliScanReport(
  url: string,
  domains: ReadonlySet<string>,
  rawFindings: readonly AriadaFinding[],
  rawConflicts: readonly unknown[],
): AriadaReport {
  const domainList = [...domains];
  const siteGrid = Object.fromEntries(
    domainList.map((domain) => [domain, []]),
  ) as Record<string, AriadaFinding[]>;
  for (const finding of rawFindings) {
    siteGrid[finding.domain]?.push(finding);
  }
  const normalized = {
    sites: [url],
    domains: domainList,
    grid: { [url]: siteGrid },
    interactions: [],
    crossSite: { systemic: [], divergence: [] },
    ...(rawConflicts.length === 0 ? {} : { aggregateFindings: rawConflicts }),
  };
  return parseAriadaReport(JSON.stringify(normalized));
}

export function listFindings(report: AriadaReport): readonly LocatedFinding[] {
  const findings: LocatedFinding[] = [];
  for (const site of report.sites) {
    for (const domain of report.domains) {
      for (const finding of report.grid[site]?.[domain] ?? []) {
        findings.push({ site, domain, finding });
      }
    }
  }
  for (const finding of report.aggregateFindings ?? []) {
    findings.push({ site: null, domain: finding.domain, finding });
  }
  return findings;
}

export function summarizeReport(report: AriadaReport, threshold: Severity): ReportSummary {
  const severityCounts = {
    minor: 0,
    moderate: 0,
    serious: 0,
    critical: 0,
  };
  let blockingFindings = 0;
  const findings = listFindings(report);
  for (const { finding } of findings) {
    severityCounts[finding.severity] += 1;
    if (SEVERITY_RANK[finding.severity] >= SEVERITY_RANK[threshold]) blockingFindings += 1;
  }
  return {
    totalFindings: findings.length,
    severityCounts,
    threshold,
    blockingFindings,
    passed: blockingFindings === 0,
  };
}

function validateFinding(
  value: unknown,
  path: string,
  domains: ReadonlySet<string>,
  expectedDomain?: string,
): void {
  const finding = record(value, path);
  nonEmptyString(finding['id'], `${path}.id`);
  nonEmptyString(finding['scanId'], `${path}.scanId`);
  const domain = nonEmptyString(finding['domain'], `${path}.domain`);
  if (expectedDomain !== undefined && domain !== expectedDomain) {
    throw new AriadaReportError(
      `${path}.domain must match grid domain ${JSON.stringify(expectedDomain)}`,
    );
  }
  if (!domains.has(domain)) {
    throw new AriadaReportError(
      `${path}.domain references unknown value ${JSON.stringify(domain)}`,
    );
  }
  nonEmptyString(finding['ruleId'], `${path}.ruleId`);
  requireEnum(finding['severity'], `${path}.severity`, SEVERITIES);
  const element = record(finding['element'], `${path}.element`);
  nonEmptyString(element['selector'], `${path}.element.selector`);
  nonEmptyString(finding['message'], `${path}.message`);
  if (finding['wcagMapping'] !== undefined)
    uniqueStrings(finding['wcagMapping'], `${path}.wcagMapping`, false);
  if (finding['regulatoryMapping'] !== undefined) {
    array(finding['regulatoryMapping'], `${path}.regulatoryMapping`).forEach((entry, index) => {
      const mappingPath = `${path}.regulatoryMapping[${index}]`;
      const mapping = record(entry, mappingPath);
      exactKeys(mapping, new Set(['framework', 'code']), ['framework', 'code'], mappingPath);
      nonEmptyString(mapping['framework'], `${mappingPath}.framework`);
      nonEmptyString(mapping['code'], `${mappingPath}.code`);
    });
  }
}

function validateInteraction(
  value: unknown,
  path: string,
  domains: ReadonlySet<string>,
): void {
  const interaction = record(value, path);
  exactKeys(
    interaction,
    new Set(['id', 'type', 'domains', 'elementKey', 'predictedEffect', 'confidence']),
    ['id', 'type', 'domains', 'elementKey', 'predictedEffect', 'confidence'],
    path,
  );
  nonEmptyString(interaction['id'], `${path}.id`);
  requireEnum(interaction['type'], `${path}.type`, ['conflict', 'synergy']);
  knownStrings(interaction['domains'], `${path}.domains`, domains);
  nonEmptyString(interaction['elementKey'], `${path}.elementKey`);
  nonEmptyString(interaction['predictedEffect'], `${path}.predictedEffect`);
  const confidence = interaction['confidence'];
  if (
    typeof confidence !== 'number' ||
    !Number.isFinite(confidence) ||
    confidence < 0 ||
    confidence > 1
  ) {
    throw new AriadaReportError(
      `${path}.confidence must be a finite number from 0 through 1`,
    );
  }
}

function exactKeys(
  value: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  required: readonly string[],
  path: string,
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.has(key))
      throw new AriadaReportError(`${path} contains unknown key ${JSON.stringify(key)}`);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key))
      throw new AriadaReportError(`${path} is missing required key ${JSON.stringify(key)}`);
  }
}

function exactMapKeys(
  value: Record<string, unknown>,
  expected: ReadonlySet<string>,
  path: string,
): void {
  for (const key of Object.keys(value)) {
    if (!expected.has(key))
      throw new AriadaReportError(`${path} contains undeclared key ${JSON.stringify(key)}`);
  }
  for (const key of expected) {
    if (!Object.hasOwn(value, key))
      throw new AriadaReportError(`${path} is missing key ${JSON.stringify(key)}`);
  }
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AriadaReportError(`${path} must be an object`);
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new AriadaReportError(`${path} must be an array`);
  return value;
}

function uniqueStrings(value: unknown, path: string, requireOne: boolean): string[] {
  const entries = array(value, path);
  if (requireOne && entries.length === 0)
    throw new AriadaReportError(`${path} must not be empty`);
  const strings = entries.map((entry, index) => nonEmptyString(entry, `${path}[${index}]`));
  if (new Set(strings).size !== strings.length)
    throw new AriadaReportError(`${path} must not contain duplicates`);
  return strings;
}

function knownStrings(
  value: unknown,
  path: string,
  known: ReadonlySet<string>,
): string[] {
  const strings = uniqueStrings(value, path, false);
  strings.forEach((entry, index) => {
    if (!known.has(entry))
      throw new AriadaReportError(
        `${path}[${index}] references unknown value ${JSON.stringify(entry)}`,
      );
  });
  return strings;
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AriadaReportError(`${path} must be a non-empty string`);
  }
  return value;
}

function absoluteHttpUrl(value: unknown, path: string): string {
  const input = nonEmptyString(value, path);
  try {
    const url = new URL(input);
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
      throw new Error('unsupported protocol');
    return url.href;
  } catch {
    throw new AriadaReportError(`${path} must be an absolute HTTP(S) URL`);
  }
}

function isoDate(value: unknown, path: string): string {
  const input = nonEmptyString(value, path);
  if (!Number.isFinite(Date.parse(input)))
    throw new AriadaReportError(`${path} must be an ISO date-time`);
  return input;
}

function finiteNumber(value: unknown, path: string, minimum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) {
    throw new AriadaReportError(
      `${path} must be a finite number greater than or equal to ${minimum}`,
    );
  }
  return value;
}

function integer(value: unknown, path: string, minimum: number): number {
  const number = finiteNumber(value, path, minimum);
  if (!Number.isInteger(number)) throw new AriadaReportError(`${path} must be an integer`);
  return number;
}

function requireKnownString(
  value: unknown,
  path: string,
  known: ReadonlySet<string>,
): string {
  const string = nonEmptyString(value, path);
  if (!known.has(string))
    throw new AriadaReportError(
      `${path} references unknown value ${JSON.stringify(string)}`,
    );
  return string;
}

function requireEnum(value: unknown, path: string, allowed: readonly string[]): string {
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new AriadaReportError(`${path} must be one of: ${allowed.join(', ')}`);
  }
  return value;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
