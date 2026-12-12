// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada-json.js` and `dist/ariada-json.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { ARIADA_SEVERITIES, type AriadaSeverity } from './config';

export const ARIADA_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json';

export interface AriadaFinding {
    readonly ruleId: string;
    readonly severity: AriadaSeverity;
    readonly message: string;
    readonly raw: Readonly<Record<string, unknown>>;
}

export interface AriadaImpactCounts {
    readonly critical: number;
    readonly serious: number;
    readonly moderate: number;
    readonly minor: number;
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
        readonly byImpact: AriadaImpactCounts;
    };
    readonly report: Readonly<Record<string, unknown>>;
    readonly exitCode: 0 | 1;
    readonly findings: readonly AriadaFinding[];
}

const ROOT_KEYS = [
    '$schema',
    'url',
    'scanId',
    'startedAt',
    'completedAt',
    'durationMs',
    'summary',
    'report',
    'exitCode',
];

const IMPACT_KEYS = ['critical', 'serious', 'moderate', 'minor'];

function record(value: unknown, path: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new TypeError(`${path} must be an object`);
    }
    return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[], path: string): void {
    const expectedSet = new Set(expected);
    for (const key of Object.keys(value)) {
        if (!expectedSet.has(key))
            throw new TypeError(`${path} contains unknown key: ${key}`);
    }
    for (const key of expected) {
        if (!Object.hasOwn(value, key))
            throw new TypeError(`${path}.${key} is required`);
    }
}

function string(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.length === 0) {
        throw new TypeError(`${path} must be a non-empty string`);
    }
    return value;
}

function integer(value: unknown, path: string): number {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
        throw new TypeError(`${path} must be a non-negative integer`);
    }
    return value;
}

function isoDate(value: unknown, path: string): string {
    const text = string(value, path);
    const timestamp = Date.parse(text);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== text) {
        throw new TypeError(`${path} must be an ISO-8601 UTC timestamp`);
    }
    return text;
}

function httpUrl(value: unknown, path: string): string {
    const text = string(value, path);
    let parsed;
    try {
        parsed = new URL(text);
    }
    catch {
        throw new TypeError(`${path} must be a valid URL`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new TypeError(`${path} must use http or https`);
    }
    return text;
}

function finding(value: unknown, path: string): AriadaFinding {
    const parsed = record(value, path);
    const severity = string(parsed.severity, `${path}.severity`);
    if (!ARIADA_SEVERITIES.includes(severity as AriadaSeverity)) {
        throw new TypeError(`${path}.severity is not an Ariada severity`);
    }
    return {
        ruleId: string(parsed.ruleId, `${path}.ruleId`),
        severity: severity as AriadaSeverity,
        message: string(parsed.message, `${path}.message`),
        raw: parsed,
    };
}

function findings(value: unknown): readonly AriadaFinding[] {
    if (Array.isArray(value)) {
        return value.map((item, index) => finding(item, `report.findings[${index}]`));
    }
    const groups = record(value, 'report.findings');
    const flattened: AriadaFinding[] = [];
    for (const [domain, entries] of Object.entries(groups)) {
        if (!Array.isArray(entries)) {
            throw new TypeError(`report.findings.${domain} must be an array`);
        }
        entries.forEach((entry, index) => {
            flattened.push(finding(entry, `report.findings.${domain}[${index}]`));
        });
    }
    return flattened;
}

function impactCounts(value: unknown): AriadaImpactCounts {
    const parsed = record(value, 'summary.byImpact');
    exactKeys(parsed, IMPACT_KEYS, 'summary.byImpact');
    return {
        critical: integer(parsed.critical, 'summary.byImpact.critical'),
        serious: integer(parsed.serious, 'summary.byImpact.serious'),
        moderate: integer(parsed.moderate, 'summary.byImpact.moderate'),
        minor: integer(parsed.minor, 'summary.byImpact.minor'),
    };
}

function verifyCounts(parsed: AriadaImpactCounts, parsedFindings: readonly AriadaFinding[]): void {
    const actual: Record<AriadaSeverity, number> = {
        critical: 0,
        serious: 0,
        moderate: 0,
        minor: 0,
    };
    for (const item of parsedFindings)
        actual[item.severity] += 1;
    for (const severity of ARIADA_SEVERITIES) {
        if (parsed[severity] !== actual[severity]) {
            throw new TypeError(`summary.byImpact.${severity} does not match report.findings`);
        }
    }
}

export function parseAriadaScanJson(json: string, expectedUrl?: string): AriadaScanEnvelope {
    let unknownEnvelope: unknown;
    try {
        unknownEnvelope = JSON.parse(json);
    }
    catch (error) {
        throw new TypeError(`Ariada scan output is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    const envelope = record(unknownEnvelope, 'scan');
    exactKeys(envelope, ROOT_KEYS, 'scan');
    if (envelope.$schema !== ARIADA_SCAN_SCHEMA) {
        throw new TypeError(`scan.$schema must equal ${ARIADA_SCAN_SCHEMA}`);
    }
    const url = httpUrl(envelope.url, 'scan.url');
    if (expectedUrl !== undefined && url !== expectedUrl) {
        throw new TypeError(`scan.url does not match requested URL: ${expectedUrl}`);
    }
    const scanId = string(envelope.scanId, 'scan.scanId');
    const startedAt = isoDate(envelope.startedAt, 'scan.startedAt');
    const completedAt = isoDate(envelope.completedAt, 'scan.completedAt');
    const durationMs = integer(envelope.durationMs, 'scan.durationMs');
    if (Date.parse(completedAt) - Date.parse(startedAt) !== durationMs) {
        throw new TypeError('scan timestamps do not match scan.durationMs');
    }
    const summary = record(envelope.summary, 'scan.summary');
    exactKeys(summary, ['total', 'byImpact'], 'scan.summary');
    const total = integer(summary.total, 'scan.summary.total');
    const byImpact = impactCounts(summary.byImpact);
    const report = record(envelope.report, 'scan.report');
    const reportScanId = string(report.scanId, 'scan.report.scanId');
    if (reportScanId !== scanId)
        throw new TypeError('scan.report.scanId does not match scan.scanId');
    const reportUrl = httpUrl(report.url, 'scan.report.url');
    if (reportUrl !== url)
        throw new TypeError('scan.report.url does not match scan.url');
    if (!Object.hasOwn(report, 'findings')) {
        throw new TypeError('scan.report.findings is required');
    }
    const parsedFindings = findings(report.findings);
    if (parsedFindings.length !== total) {
        throw new TypeError('scan.summary.total does not match scan.report.findings');
    }
    verifyCounts(byImpact, parsedFindings);
    if (envelope.exitCode !== 0 && envelope.exitCode !== 1) {
        throw new TypeError('scan.exitCode must be 0 or 1');
    }
    return {
        $schema: ARIADA_SCAN_SCHEMA,
        url,
        scanId,
        startedAt,
        completedAt,
        durationMs,
        summary: { total, byImpact },
        report,
        exitCode: envelope.exitCode as 0 | 1,
        findings: parsedFindings,
    };
}
