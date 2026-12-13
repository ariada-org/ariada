// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open } from 'node:fs/promises';

import { MailchimpAriadaError } from './errors.js';
import { CLI_SCAN_SCHEMA, SEVERITIES, type AriadaConflictFinding, type AriadaElementRef, type AriadaFinding, type AriadaRegulatoryRef, type AriadaReport, type CliScanEnvelope, type Severity } from './types.js';

const MAX_REPORT_BYTES = 50 * 1024 * 1024;
const FRAMEWORKS = ['WCAG', 'EN 301 549', 'ADA', 'EAA', 'GDPR', 'Section 508'] as const;
const FINDING_KEYS = [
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
];

function invalid(path: string, message: string): never {
    throw new MailchimpAriadaError('REPORT_INVALID', `${path}: ${message}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return invalid(path, 'expected an object');
    }
    return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, path: string, required: readonly string[], optional: readonly string[] = []): void {
    const allowed = new Set([...required, ...optional]);
    for (const key of Object.keys(value)) {
        if (!allowed.has(key))
            invalid(path, `unexpected property ${JSON.stringify(key)}`);
    }
    for (const key of required) {
        if (!Object.hasOwn(value, key))
            invalid(path, `missing property ${JSON.stringify(key)}`);
    }
}

function nonEmptyString(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.length === 0) {
        return invalid(path, 'expected a non-empty string');
    }
    return value;
}

function optionalString(value: unknown, path: string): string | undefined {
    if (value === undefined)
        return undefined;
    if (typeof value !== 'string')
        return invalid(path, 'expected a string');
    return value;
}

function finiteNumber(value: unknown, path: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return invalid(path, 'expected a finite number');
    }
    return value;
}

function nonNegativeInteger(value: unknown, path: string): number {
    const result = finiteNumber(value, path);
    if (!Number.isInteger(result) || result < 0) {
        return invalid(path, 'expected a non-negative integer');
    }
    return result;
}

function array(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value))
        return invalid(path, 'expected an array');
    return value;
}

function stringArray(value: unknown, path: string): string[] {
    return array(value, path).map((item, index) => nonEmptyString(item, `${path}[${index}]`));
}

function parseElement(value: unknown, path: string): AriadaElementRef {
    const element = record(value, path);
    exactKeys(element, path, ['selector'], ['backendNodeId', 'role', 'name']);
    const backendNodeId = element['backendNodeId'] === undefined
        ? undefined
        : nonNegativeInteger(element['backendNodeId'], `${path}.backendNodeId`);
    const role = optionalString(element['role'], `${path}.role`);
    const name = optionalString(element['name'], `${path}.name`);
    return {
        selector: nonEmptyString(element['selector'], `${path}.selector`),
        ...(backendNodeId === undefined ? {} : { backendNodeId }),
        ...(role === undefined ? {} : { role }),
        ...(name === undefined ? {} : { name }),
    };
}

function parseRegulatoryRef(value: unknown, path: string): AriadaRegulatoryRef {
    const ref = record(value, path);
    exactKeys(ref, path, ['framework', 'code']);
    const framework = nonEmptyString(ref['framework'], `${path}.framework`);
    if (!FRAMEWORKS.includes(framework as AriadaRegulatoryRef['framework'])) {
        invalid(`${path}.framework`, `expected one of ${FRAMEWORKS.join(', ')}`);
    }
    return {
        framework: framework as AriadaRegulatoryRef['framework'],
        code: nonEmptyString(ref['code'], `${path}.code`),
    };
}

function parseFinding(value: unknown, path: string, expectedScanId: string, expectedDomain: string, extraKeys: readonly string[] = []): AriadaFinding {
    const finding = record(value, path);
    exactKeys(finding, path, ['id', 'scanId', 'domain', 'ruleId', 'severity', 'element', 'message'], [...FINDING_KEYS.slice(7), ...extraKeys]);
    const scanId = nonEmptyString(finding['scanId'], `${path}.scanId`);
    if (scanId !== expectedScanId)
        invalid(`${path}.scanId`, 'does not match the envelope scanId');
    const domain = nonEmptyString(finding['domain'], `${path}.domain`);
    if (domain !== expectedDomain) {
        invalid(`${path}.domain`, `expected ${JSON.stringify(expectedDomain)}`);
    }
    const severity = nonEmptyString(finding['severity'], `${path}.severity`);
    if (!SEVERITIES.includes(severity as Severity)) {
        invalid(`${path}.severity`, `expected one of ${SEVERITIES.join(', ')}`);
    }
    const confidence = finding['confidence'] === undefined
        ? undefined
        : finiteNumber(finding['confidence'], `${path}.confidence`);
    if (confidence !== undefined && (confidence < 0 || confidence > 1)) {
        invalid(`${path}.confidence`, 'expected a value from 0 through 1');
    }
    const criterion = optionalString(finding['criterion'], `${path}.criterion`);
    const fingerprint = optionalString(finding['fingerprint'], `${path}.fingerprint`);
    const wcagMapping = finding['wcagMapping'] === undefined
        ? undefined
        : stringArray(finding['wcagMapping'], `${path}.wcagMapping`);
    const regulatoryMapping = finding['regulatoryMapping'] === undefined
        ? undefined
        : array(finding['regulatoryMapping'], `${path}.regulatoryMapping`).map((item, index) => parseRegulatoryRef(item, `${path}.regulatoryMapping[${index}]`));
    return {
        id: nonEmptyString(finding['id'], `${path}.id`),
        scanId,
        domain,
        ruleId: nonEmptyString(finding['ruleId'], `${path}.ruleId`),
        severity: severity as Severity,
        element: parseElement(finding['element'], `${path}.element`),
        message: nonEmptyString(finding['message'], `${path}.message`),
        ...(criterion === undefined ? {} : { criterion }),
        ...(wcagMapping === undefined ? {} : { wcagMapping }),
        ...(regulatoryMapping === undefined ? {} : { regulatoryMapping }),
        ...(fingerprint === undefined ? {} : { fingerprint }),
        ...(confidence === undefined ? {} : { confidence }),
    };
}

function parseConflict(value: unknown, path: string, scanId: string): AriadaConflictFinding {
    const raw = record(value, path);
    const base = parseFinding(raw, path, scanId, 'cross', ['conflictingDomains', 'participants', 'remediation']);
    const remediation = optionalString(raw['remediation'], `${path}.remediation`);
    return {
        ...base,
        conflictingDomains: stringArray(raw['conflictingDomains'], `${path}.conflictingDomains`),
        participants: array(raw['participants'], `${path}.participants`).map((item, index) => parseElement(item, `${path}.participants[${index}]`)),
        ...(remediation === undefined ? {} : { remediation }),
    };
}

function parseReport(value: unknown, expectedUrl: string, scanId: string): AriadaReport {
    const report = record(value, '$.report');
    exactKeys(report, '$.report', [
        'scanId',
        'url',
        'timestamp',
        'snapshot',
        'findings',
        'conflicts',
        'stats',
    ]);
    if (nonEmptyString(report['scanId'], '$.report.scanId') !== scanId) {
        invalid('$.report.scanId', 'does not match $.scanId');
    }
    if (nonEmptyString(report['url'], '$.report.url') !== expectedUrl) {
        invalid('$.report.url', 'does not match $.url');
    }
    const rawFindings = record(report['findings'], '$.report.findings');
    const findings: Record<string, AriadaFinding[]> = {};
    for (const [domain, domainFindings] of Object.entries(rawFindings)) {
        if (domain.length === 0)
            invalid('$.report.findings', 'domain keys must be non-empty');
        findings[domain] = array(domainFindings, `$.report.findings.${domain}`).map((item, index) => parseFinding(item, `$.report.findings.${domain}[${index}]`, scanId, domain));
    }
    const allFindings = Object.values(findings).flat();
    const rawStats = record(report['stats'], '$.report.stats');
    exactKeys(rawStats, '$.report.stats', [
        'totalViolations',
        'durationMs',
        'analyzersRun',
        'elementsScanned',
    ]);
    const totalViolations = nonNegativeInteger(rawStats['totalViolations'], '$.report.stats.totalViolations');
    if (totalViolations !== allFindings.length) {
        invalid('$.report.stats.totalViolations', 'must equal the number of report findings');
    }
    return {
        scanId,
        url: expectedUrl,
        timestamp: nonNegativeInteger(report['timestamp'], '$.report.timestamp'),
        snapshot: record(report['snapshot'], '$.report.snapshot'),
        findings,
        conflicts: array(report['conflicts'], '$.report.conflicts').map((item, index) => parseConflict(item, `$.report.conflicts[${index}]`, scanId)),
        stats: {
            totalViolations,
            durationMs: nonNegativeInteger(rawStats['durationMs'], '$.report.stats.durationMs'),
            analyzersRun: stringArray(rawStats['analyzersRun'], '$.report.stats.analyzersRun'),
            elementsScanned: nonNegativeInteger(rawStats['elementsScanned'], '$.report.stats.elementsScanned'),
        },
    };
}

function isoTimestamp(value: unknown, path: string): string {
    const result = nonEmptyString(value, path);
    const time = Date.parse(result);
    if (!Number.isFinite(time) || new Date(time).toISOString() !== result) {
        return invalid(path, 'expected a canonical ISO 8601 timestamp');
    }
    return result;
}

function countFindings(findings: AriadaFinding[]): Record<Severity, number> {
    const counts = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    for (const finding of findings)
        counts[finding.severity] += 1;
    return counts;
}

export function parseCliScan(value: unknown, expectedUrl?: string): CliScanEnvelope {
    const envelope = record(value, '$');
    exactKeys(envelope, '$', [
        '$schema',
        'url',
        'scanId',
        'startedAt',
        'completedAt',
        'durationMs',
        'summary',
        'report',
        'exitCode',
    ]);
    if (envelope['$schema'] !== CLI_SCAN_SCHEMA) {
        invalid('$.$schema', `expected ${CLI_SCAN_SCHEMA}`);
    }
    const url = nonEmptyString(envelope['url'], '$.url');
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
            throw new Error('protocol');
    }
    catch {
        invalid('$.url', 'expected an absolute http(s) URL');
    }
    if (expectedUrl !== undefined && url !== expectedUrl)
        invalid('$.url', 'unexpected scan target');
    const scanId = nonEmptyString(envelope['scanId'], '$.scanId');
    const startedAt = isoTimestamp(envelope['startedAt'], '$.startedAt');
    const completedAt = isoTimestamp(envelope['completedAt'], '$.completedAt');
    const durationMs = nonNegativeInteger(envelope['durationMs'], '$.durationMs');
    if (Date.parse(completedAt) - Date.parse(startedAt) !== durationMs) {
        invalid('$.durationMs', 'must equal completedAt minus startedAt');
    }
    const report = parseReport(envelope['report'], url, scanId);
    const findings = Object.values(report.findings).flat();
    const summary = record(envelope['summary'], '$.summary');
    exactKeys(summary, '$.summary', ['total', 'byImpact']);
    const total = nonNegativeInteger(summary['total'], '$.summary.total');
    if (total !== findings.length)
        invalid('$.summary.total', 'must equal the number of findings');
    const rawCounts = record(summary['byImpact'], '$.summary.byImpact');
    exactKeys(rawCounts, '$.summary.byImpact', SEVERITIES);
    const expectedCounts = countFindings(findings);
    const byImpact: Record<Severity, number> = {} as Record<Severity, number>;
    for (const severity of SEVERITIES) {
        const count = nonNegativeInteger(rawCounts[severity], `$.summary.byImpact.${severity}`);
        if (count !== expectedCounts[severity]) {
            invalid(`$.summary.byImpact.${severity}`, 'must match report findings');
        }
        byImpact[severity] = count;
    }
    const exitCode = envelope['exitCode'];
    if (exitCode !== 0 && exitCode !== 1)
        invalid('$.exitCode', 'expected 0 or 1');
    return {
        $schema: CLI_SCAN_SCHEMA,
        url,
        scanId,
        startedAt,
        completedAt,
        durationMs,
        summary: { total, byImpact },
        report,
        exitCode,
    };
}

export function parseCliScanText(text: string, expectedUrl?: string): CliScanEnvelope {
    let value: unknown;
    try {
        value = JSON.parse(text);
    }
    catch (error) {
        throw new MailchimpAriadaError('REPORT_INVALID', '$: invalid JSON', { cause: error });
    }
    return parseCliScan(value, expectedUrl);
}

export async function readCliScan(path: string, expectedUrl?: string): Promise<CliScanEnvelope> {
    // One open, and both questions asked of the handle. Asking the path twice
    // — once with `stat` and once with `readFile` — leaves a gap in which the
    // name can come to mean a different file, and the size bound then vouches
    // for contents it never saw. (Recorded divergence from dist/, whose
    // recovered form asked twice; see the release registry.)
    const handle = await open(path, 'r').catch((error) => {
        throw new MailchimpAriadaError('REPORT_INVALID', `Cannot stat scanner report: ${path}`, { cause: error });
    });
    try {
        const metadata = await handle.stat().catch((error) => {
            throw new MailchimpAriadaError('REPORT_INVALID', `Cannot stat scanner report: ${path}`, { cause: error });
        });
        if (!metadata.isFile() || metadata.size > MAX_REPORT_BYTES) {
            throw new MailchimpAriadaError('REPORT_INVALID', `Scanner report must be a file no larger than ${MAX_REPORT_BYTES} bytes: ${path}`);
        }
        let text: string;
        try {
            text = await handle.readFile('utf8');
        }
        catch (error) {
            if (error instanceof MailchimpAriadaError)
                throw error;
            throw new MailchimpAriadaError('REPORT_INVALID', `Cannot read scanner report: ${path}`, { cause: error });
        }
        return parseCliScanText(text, expectedUrl);
    }
    finally {
        await handle.close();
    }
}
