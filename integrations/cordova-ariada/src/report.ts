// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { readFile } from 'node:fs/promises';

import { CordovaAriadaError } from './errors.js';
import { SEVERITIES, type AriadaFinding, type AriadaMultiDomainReport, type Severity } from './types.js';

const FRAMEWORKS = ['WCAG', 'EN 301 549', 'ADA', 'EAA', 'GDPR', 'Section 508'];
const SINGLE_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';

function reportError(path: string, message: string): never {
  throw new CordovaAriadaError('ARIADA_REPORT_INVALID', `${path}: ${message}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return reportError(path, 'expected an object');
  }
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, path: string, allowed: readonly string[]): void {
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(value)) {
    if (!allowedSet.has(key))
      reportError(path, `unexpected property ${key}`);
  }
}

function string(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.length === 0)
    return reportError(path, 'expected a non-empty string');
  return value;
}

function finiteNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value))
    return reportError(path, 'expected a finite number');
  return value;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value))
    return reportError(path, 'expected an array');
  return value;
}

function stringArray(value: unknown, path: string): string[] {
  return array(value, path).map((item, index) => string(item, `${path}[${index}]`));
}

function uniqueStringArray(value: unknown, path: string): string[] {
  const values = stringArray(value, path);
  if (new Set(values).size !== values.length)
    reportError(path, 'values must be unique');
  return values;
}

function optionalString(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : string(value, path);
}

function parseFinding(value: unknown, path: string, expectedDomain?: string): AriadaFinding {
  const finding = record(value, path);
  exactKeys(finding, path, [
    'id',
    'scanId',
    'domain',
    'ruleId',
    'severity',
    'element',
    'message',
    'criterion',
    'wcagMapping',
    'regulatoryMapping',
    'fingerprint',
    'confidence',
  ]);
  const domain = string(finding['domain'], `${path}.domain`);
  if (expectedDomain !== undefined && domain !== expectedDomain) {
    reportError(`${path}.domain`, `expected ${expectedDomain}, received ${domain}`);
  }
  const severity = string(finding['severity'], `${path}.severity`);
  if (!SEVERITIES.includes(severity as Severity)) {
    reportError(`${path}.severity`, `expected one of ${SEVERITIES.join(', ')}`);
  }
  const element = record(finding['element'], `${path}.element`);
  exactKeys(element, `${path}.element`, ['selector', 'backendNodeId', 'role', 'name']);
  const selector = string(element['selector'], `${path}.element.selector`);
  if (element['backendNodeId'] !== undefined) {
    const backendNodeId = finiteNumber(element['backendNodeId'], `${path}.element.backendNodeId`);
    if (!Number.isInteger(backendNodeId) || backendNodeId < 0) {
      reportError(`${path}.element.backendNodeId`, 'expected a non-negative integer');
    }
  }
  optionalString(element['role'], `${path}.element.role`);
  optionalString(element['name'], `${path}.element.name`);
  if (finding['wcagMapping'] !== undefined) {
    stringArray(finding['wcagMapping'], `${path}.wcagMapping`);
  }
  if (finding['regulatoryMapping'] !== undefined) {
    array(finding['regulatoryMapping'], `${path}.regulatoryMapping`).forEach((item, index) => {
      const refPath = `${path}.regulatoryMapping[${index}]`;
      const ref = record(item, refPath);
      exactKeys(ref, refPath, ['framework', 'code']);
      const framework = string(ref['framework'], `${refPath}.framework`);
      if (!FRAMEWORKS.includes(framework)) {
        reportError(`${refPath}.framework`, 'unknown regulatory framework');
      }
      string(ref['code'], `${refPath}.code`);
    });
  }
  optionalString(finding['criterion'], `${path}.criterion`);
  optionalString(finding['fingerprint'], `${path}.fingerprint`);
  if (finding['confidence'] !== undefined) {
    const confidence = finiteNumber(finding['confidence'], `${path}.confidence`);
    if (confidence < 0 || confidence > 1)
      reportError(`${path}.confidence`, 'expected 0 through 1');
  }
  string(finding['id'], `${path}.id`);
  string(finding['scanId'], `${path}.scanId`);
  string(finding['ruleId'], `${path}.ruleId`);
  string(finding['message'], `${path}.message`);
  void selector;
  return finding as unknown as AriadaFinding;
}

function assertSubset(values: string[], allowed: Set<string>, path: string): void {
  for (const value of values) {
    if (!allowed.has(value))
      reportError(path, `unknown reference ${value}`);
  }
}

export function parseAriadaReport(value: unknown): AriadaMultiDomainReport {
  const root = record(value, '$');
  exactKeys(root, '$', [
    'sites',
    'domains',
    'grid',
    'interactions',
    'crossSite',
    'aggregateFindings',
  ]);
  const sites = uniqueStringArray(root['sites'], '$.sites');
  const domains = uniqueStringArray(root['domains'], '$.domains');
  if (sites.length === 0)
    reportError('$.sites', 'expected at least one site');
  if (domains.length === 0)
    reportError('$.domains', 'expected at least one domain');
  const siteSet = new Set(sites);
  const domainSet = new Set(domains);
  const grid = record(root['grid'], '$.grid');
  exactKeys(grid, '$.grid', sites);
  for (const site of sites) {
    const siteGrid = record(grid[site], `$.grid[${JSON.stringify(site)}]`);
    exactKeys(siteGrid, `$.grid[${JSON.stringify(site)}]`, domains);
    for (const domain of domains) {
      array(siteGrid[domain], `$.grid[${JSON.stringify(site)}].${domain}`).forEach((finding, index) => parseFinding(finding, `$.grid[${JSON.stringify(site)}].${domain}[${index}]`, domain));
    }
  }
  array(root['interactions'], '$.interactions').forEach((value, index) => {
    const path = `$.interactions[${index}]`;
    const interaction = record(value, path);
    exactKeys(interaction, path, [
      'id',
      'type',
      'domains',
      'elementKey',
      'predictedEffect',
      'confidence',
    ]);
    string(interaction['id'], `${path}.id`);
    const type = string(interaction['type'], `${path}.type`);
    if (type !== 'conflict' && type !== 'synergy')
      reportError(`${path}.type`, 'unknown interaction type');
    const interactionDomains = uniqueStringArray(interaction['domains'], `${path}.domains`);
    assertSubset(interactionDomains, domainSet, `${path}.domains`);
    string(interaction['elementKey'], `${path}.elementKey`);
    string(interaction['predictedEffect'], `${path}.predictedEffect`);
    const confidence = finiteNumber(interaction['confidence'], `${path}.confidence`);
    if (confidence < 0 || confidence > 1)
      reportError(`${path}.confidence`, 'expected 0 through 1');
  });
  const crossSite = record(root['crossSite'], '$.crossSite');
  exactKeys(crossSite, '$.crossSite', ['systemic', 'divergence']);
  array(crossSite['systemic'], '$.crossSite.systemic').forEach((value, index) => {
    const path = `$.crossSite.systemic[${index}]`;
    const issue = record(value, path);
    exactKeys(issue, path, ['domain', 'ruleId', 'affectedSites']);
    const domain = string(issue['domain'], `${path}.domain`);
    if (!domainSet.has(domain))
      reportError(`${path}.domain`, `unknown domain ${domain}`);
    string(issue['ruleId'], `${path}.ruleId`);
    assertSubset(uniqueStringArray(issue['affectedSites'], `${path}.affectedSites`), siteSet, `${path}.affectedSites`);
  });
  array(crossSite['divergence'], '$.crossSite.divergence').forEach((value, index) => {
    const path = `$.crossSite.divergence[${index}]`;
    const divergence = record(value, path);
    exactKeys(divergence, path, ['domain', 'ruleId', 'failingSites', 'passingSites']);
    const domain = string(divergence['domain'], `${path}.domain`);
    if (!domainSet.has(domain))
      reportError(`${path}.domain`, `unknown domain ${domain}`);
    string(divergence['ruleId'], `${path}.ruleId`);
    assertSubset(uniqueStringArray(divergence['failingSites'], `${path}.failingSites`), siteSet, `${path}.failingSites`);
    assertSubset(uniqueStringArray(divergence['passingSites'], `${path}.passingSites`), siteSet, `${path}.passingSites`);
  });
  if (root['aggregateFindings'] !== undefined) {
    array(root['aggregateFindings'], '$.aggregateFindings').forEach((finding, index) => {
      parseFinding(finding, `$.aggregateFindings[${index}]`);
    });
  }
  return root as unknown as AriadaMultiDomainReport;
}

export async function readAriadaReport(path: string): Promise<AriadaMultiDomainReport> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  }
  catch (error) {
    throw new CordovaAriadaError('ARIADA_REPORT_INVALID', `Cannot read Ariada report: ${path}`, {
      cause: error,
    });
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  }
  catch (error) {
    throw new CordovaAriadaError('ARIADA_REPORT_INVALID', `${path}: invalid JSON`, {
      cause: error,
    });
  }
  return parseAriadaReport(value);
}

function singleScanFindings(report: Record<string, unknown>): AriadaFinding[] {
  const value = report['findings'];
  const findings = Array.isArray(value)
    ? value.map((finding, index) => parseFinding(finding, `$.report.findings[${index}]`))
    : Object.entries(record(value, '$.report.findings')).flatMap(([group, entries]) => array(entries, `$.report.findings.${group}`).map((finding, index) => parseFinding(finding, `$.report.findings.${group}[${index}]`)));
  return findings.map((finding, index) => {
    if (finding.domain !== 'a11y' && finding.domain !== 'accessibility') {
      return reportError(`$.report.findings[${index}].domain`, `expected a11y, received ${finding.domain}`);
    }
    return { ...finding, domain: 'accessibility' };
  });
}

export function parseAriadaSingleScan(value: unknown, expectedUrl: string): { exitCode: 0 | 1; report: AriadaMultiDomainReport } {
  const envelope = record(value, '$');
  if (envelope['$schema'] !== SINGLE_SCAN_SCHEMA) {
    reportError('$.$schema', `expected ${SINGLE_SCAN_SCHEMA}`);
  }
  if (string(envelope['url'], '$.url') !== expectedUrl)
    reportError('$.url', 'unexpected scan URL');
  const rawReport = record(envelope['report'], '$.report');
  string(rawReport['scanId'], '$.report.scanId');
  if (string(rawReport['url'], '$.report.url') !== expectedUrl) {
    reportError('$.report.url', 'unexpected scan URL');
  }
  const findings = singleScanFindings(rawReport);
  const summary = record(envelope['summary'], '$.summary');
  const total = finiteNumber(summary['total'], '$.summary.total');
  if (!Number.isInteger(total) || total !== findings.length) {
    reportError('$.summary.total', 'must match the number of findings');
  }
  const expectedCounts = countBySeverity(findings);
  const rawCounts = record(summary['byImpact'], '$.summary.byImpact');
  for (const severity of SEVERITIES) {
    if (finiteNumber(rawCounts[severity], `$.summary.byImpact.${severity}`) !== expectedCounts[severity]) {
      reportError(`$.summary.byImpact.${severity}`, 'must match the findings');
    }
  }
  const exitCode = envelope['exitCode'];
  if (exitCode !== 0 && exitCode !== 1)
    reportError('$.exitCode', 'expected 0 or 1');
  if (exitCode === 1 && findings.length === 0) {
    reportError('$.exitCode', 'cannot report violations without findings');
  }
  const normalized = parseAriadaReport({
    sites: [expectedUrl],
    domains: ['accessibility'],
    grid: { [expectedUrl]: { accessibility: findings } },
    interactions: [],
    crossSite: { systemic: [], divergence: [] },
  });
  return { exitCode, report: normalized } as { exitCode: 0 | 1; report: AriadaMultiDomainReport };
}

export async function readAriadaSingleScan(path: string, expectedUrl: string): Promise<{ exitCode: 0 | 1; report: AriadaMultiDomainReport }> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  }
  catch (error) {
    throw new CordovaAriadaError('ARIADA_REPORT_INVALID', `Cannot read Ariada scan: ${path}`, {
      cause: error,
    });
  }
  try {
    return parseAriadaSingleScan(JSON.parse(text), expectedUrl);
  }
  catch (error) {
    if (error instanceof CordovaAriadaError)
      throw error;
    throw new CordovaAriadaError('ARIADA_REPORT_INVALID', `${path}: invalid JSON`, {
      cause: error,
    });
  }
}

export function flattenAriadaFindings(report: AriadaMultiDomainReport): AriadaFinding[] {
  const findings: AriadaFinding[] = [];
  for (const site of report.sites) {
    for (const domain of report.domains)
      findings.push(...(report.grid[site]?.[domain] ?? []));
  }
  findings.push(...(report.aggregateFindings ?? []));
  return findings;
}

export function countBySeverity(findings: readonly AriadaFinding[]): Readonly<Record<Severity, number>> {
  const counts = { minor: 0, moderate: 0, serious: 0, critical: 0 };
  for (const finding of findings)
    counts[finding.severity] += 1;
  return counts;
}
