// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open } from 'node:fs/promises';

import { LitmusAriadaError } from './errors.js';
import { SEVERITIES, type AriadaFinding, type AriadaReport, type CliScanEnvelope, type Severity } from './types.js';

export const CLI_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';

const MAX_REPORT_BYTES = 50 * 1024 * 1024;

function invalid(path: string, message: string): never {
    throw new LitmusAriadaError('REPORT_INVALID', `${path}: ${message}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return invalid(path, 'expected an object');
    }
    return value as Record<string, unknown>;
}

function array(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value))
        return invalid(path, 'expected an array');
    return value;
}

function exactKeys(value: Record<string, unknown>, path: string, keys: readonly string[]): void {
    const expected = new Set(keys);
    for (const key of Object.keys(value)) {
        if (!expected.has(key))
            invalid(`${path}.${key}`, 'unexpected property');
    }
    for (const key of keys) {
        if (!(key in value))
            invalid(`${path}.${key}`, 'missing property');
    }
}

function string(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.length === 0)
        return invalid(path, 'expected a non-empty string');
    return value;
}

function optionalString(value: unknown, path: string): string | undefined {
    return value === undefined ? undefined : string(value, path);
}

function integer(value: unknown, path: string): number {
    if (!Number.isSafeInteger(value) || (value as number) < 0) {
        return invalid(path, 'expected a non-negative safe integer');
    }
    return value as number;
}

function stringArray(value: unknown, path: string): string[] {
    return array(value, path).map((item, index) => string(item, `${path}[${index}]`));
}

function parseFinding(value: unknown, path: string, scanId: string, domain: string): AriadaFinding {
    const finding = record(value, path);
    const severity = string(finding['severity'], `${path}.severity`);
    if (!SEVERITIES.includes(severity as Severity))
        invalid(`${path}.severity`, 'unknown severity');
    const findingScanId = string(finding['scanId'], `${path}.scanId`);
    if (findingScanId !== scanId)
        invalid(`${path}.scanId`, 'does not match envelope scanId');
    const findingDomain = string(finding['domain'], `${path}.domain`);
    if (findingDomain !== domain)
        invalid(`${path}.domain`, 'does not match findings domain');
    const criterion = optionalString(finding['criterion'], `${path}.criterion`);
    const fingerprint = optionalString(finding['fingerprint'], `${path}.fingerprint`);
    const wcagMapping = finding['wcagMapping'] === undefined
        ? undefined
        : stringArray(finding['wcagMapping'], `${path}.wcagMapping`);
    const regulatoryMapping = finding['regulatoryMapping'] === undefined
        ? undefined
        : array(finding['regulatoryMapping'], `${path}.regulatoryMapping`).map((item, index) => record(item, `${path}.regulatoryMapping[${index}]`));
    const confidence = finding['confidence'];
    if (confidence !== undefined && (typeof confidence !== 'number' || confidence < 0 || confidence > 1)) {
        invalid(`${path}.confidence`, 'expected a number from 0 to 1');
    }
    return {
        id: string(finding['id'], `${path}.id`),
        scanId,
        domain,
        ruleId: string(finding['ruleId'], `${path}.ruleId`),
        severity: severity as Severity,
        element: record(finding['element'], `${path}.element`),
        message: string(finding['message'], `${path}.message`),
        ...(criterion === undefined ? {} : { criterion }),
        ...(wcagMapping === undefined ? {} : { wcagMapping }),
        ...(regulatoryMapping === undefined ? {} : { regulatoryMapping }),
        ...(fingerprint === undefined ? {} : { fingerprint }),
        ...(confidence === undefined ? {} : { confidence }),
    };
}

function parseReport(value: unknown, url: string, scanId: string): AriadaReport {
    const report = record(value, '$.report');
    exactKeys(report, '$.report', ['scanId', 'url', 'timestamp', 'snapshot', 'findings', 'conflicts', 'stats']);
    if (string(report['scanId'], '$.report.scanId') !== scanId)
        invalid('$.report.scanId', 'does not match $.scanId');
    if (string(report['url'], '$.report.url') !== url)
        invalid('$.report.url', 'does not match $.url');
    const rawFindings = record(report['findings'], '$.report.findings');
    const findings: Record<string, AriadaFinding[]> = {};
    for (const [domain, entries] of Object.entries(rawFindings)) {
        if (domain.length === 0)
            invalid('$.report.findings', 'domain names must be non-empty');
        findings[domain] = array(entries, `$.report.findings.${domain}`).map((entry, index) => parseFinding(entry, `$.report.findings.${domain}[${index}]`, scanId, domain));
    }
    const conflicts = array(report['conflicts'], '$.report.conflicts').map((entry, index) => {
        const conflict = record(entry, `$.report.conflicts[${index}]`);
        return parseFinding(conflict, `$.report.conflicts[${index}]`, scanId, 'cross');
    });
    const stats = record(report['stats'], '$.report.stats');
    exactKeys(stats, '$.report.stats', ['totalViolations', 'durationMs', 'analyzersRun', 'elementsScanned']);
    const totalViolations = integer(stats['totalViolations'], '$.report.stats.totalViolations');
    if (totalViolations !== Object.values(findings).flat().length) {
        invalid('$.report.stats.totalViolations', 'must equal the number of findings');
    }
    return {
        scanId,
        url,
        timestamp: integer(report['timestamp'], '$.report.timestamp'),
        snapshot: record(report['snapshot'], '$.report.snapshot'),
        findings,
        conflicts,
        stats: {
            totalViolations,
            durationMs: integer(stats['durationMs'], '$.report.stats.durationMs'),
            analyzersRun: stringArray(stats['analyzersRun'], '$.report.stats.analyzersRun'),
            elementsScanned: integer(stats['elementsScanned'], '$.report.stats.elementsScanned'),
        },
    };
}

function isoTimestamp(value: unknown, path: string): string {
    const result = string(value, path);
    if (!Number.isFinite(Date.parse(result)) || new Date(result).toISOString() !== result) {
        return invalid(path, 'expected a canonical ISO 8601 timestamp');
    }
    return result;
}

export function parseCliScan(value: unknown, expectedUrl?: string): CliScanEnvelope {
    const envelope = record(value, '$');
    exactKeys(envelope, '$', ['$schema', 'url', 'scanId', 'startedAt', 'completedAt', 'durationMs', 'summary', 'report', 'exitCode']);
    if (envelope['$schema'] !== CLI_SCAN_SCHEMA)
        invalid('$.$schema', `expected ${CLI_SCAN_SCHEMA}`);
    const url = string(envelope['url'], '$.url');
    let parsedUrl: URL;
    try {
        parsedUrl = new URL(url);
    }
    catch {
        return invalid('$.url', 'expected an absolute URL');
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:')
        invalid('$.url', 'expected http or https');
    if (expectedUrl !== undefined && url !== expectedUrl)
        invalid('$.url', 'does not match requested target');
    const scanId = string(envelope['scanId'], '$.scanId');
    const startedAt = isoTimestamp(envelope['startedAt'], '$.startedAt');
    const completedAt = isoTimestamp(envelope['completedAt'], '$.completedAt');
    const durationMs = integer(envelope['durationMs'], '$.durationMs');
    if (Date.parse(completedAt) - Date.parse(startedAt) !== durationMs)
        invalid('$.durationMs', 'does not match timestamps');
    const report = parseReport(envelope['report'], url, scanId);
    const allFindings = Object.values(report.findings).flat();
    const summary = record(envelope['summary'], '$.summary');
    exactKeys(summary, '$.summary', ['total', 'byImpact']);
    const total = integer(summary['total'], '$.summary.total');
    if (total !== allFindings.length)
        invalid('$.summary.total', 'must equal the number of findings');
    const counts = record(summary['byImpact'], '$.summary.byImpact');
    exactKeys(counts, '$.summary.byImpact', SEVERITIES);
    const byImpact: Record<Severity, number> = {} as Record<Severity, number>;
    for (const severity of SEVERITIES) {
        const count = integer(counts[severity], `$.summary.byImpact.${severity}`);
        if (count !== allFindings.filter((finding) => finding.severity === severity).length) {
            invalid(`$.summary.byImpact.${severity}`, 'must match findings');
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
        throw new LitmusAriadaError('REPORT_INVALID', '$: invalid JSON', { cause: error });
    }
    return parseCliScan(value, expectedUrl);
}

export async function readCliScan(path: string, expectedUrl?: string): Promise<CliScanEnvelope> {
    // One open, and both questions asked of the handle. Asking the path twice
    // leaves a gap in which the name can come to mean a different file, and
    // the answer to the first question then vouches for the second one's
    // contents. (Recorded divergence from dist/, whose recovered form asked
    // twice; see the release registry.)
    const handle = await open(path, 'r').catch((error) => {
        throw new LitmusAriadaError('REPORT_INVALID', `Cannot stat scanner report: ${path}`, { cause: error });
    });
    try {
        const metadata = await handle.stat();
        if (!metadata.isFile() || metadata.size > MAX_REPORT_BYTES) {
            throw new LitmusAriadaError('REPORT_INVALID', `Scanner report must be a file no larger than ${MAX_REPORT_BYTES} bytes`);
        }
        return parseCliScanText(await handle.readFile('utf8'), expectedUrl);
    }
    finally {
        await handle.close();
    }
}
