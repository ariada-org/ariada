// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const CLI_SCAN_SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json' as const;
export const ARIADA_IMPACTS = ['critical', 'serious', 'moderate', 'minor'] as const;

export type AriadaImpact = (typeof ARIADA_IMPACTS)[number];
export type AriadaImpactCounts = Readonly<Record<AriadaImpact, number>>;

export interface AriadaFinding {
    readonly ruleId: string;
    readonly severity: AriadaImpact;
    readonly message: string;
    readonly domain?: string;
    readonly [key: string]: unknown;
}

export interface CliScanReport {
    readonly $schema: typeof CLI_SCAN_SCHEMA;
    readonly url: string;
    readonly scanId?: string;
    readonly startedAt: string;
    readonly completedAt: string;
    readonly durationMs: number;
    readonly summary: {
        readonly total: number;
        readonly byImpact: AriadaImpactCounts;
    };
    readonly report: Readonly<Record<string, unknown>>;
    readonly findings: readonly AriadaFinding[];
    readonly exitCode: 0 | 1;
}

export class CliScanParseError extends TypeError {
    readonly path: string;
    constructor(path: string, detail: string) {
        super(`Invalid Ariada cli-scan.v1 at ${path}: ${detail}`);
        this.name = 'CliScanParseError';
        this.path = path;
    }
}

const IMPACT_SET: ReadonlySet<string> = new Set(ARIADA_IMPACTS);
const TOP_LEVEL_KEYS = new Set([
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

function invalid(path: string, detail: string): never {
    throw new CliScanParseError(path, detail);
}

function decode(input: unknown): unknown {
    if (typeof input !== 'string')
        return input;
    if (input.trim() === '')
        return invalid('$', 'JSON text must not be empty');
    try {
        return JSON.parse(input);
    }
    catch (error) {
        return invalid('$', `must be valid JSON (${error instanceof Error ? error.message : 'unknown error'})`);
    }
}

function record(value: unknown, path: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return invalid(path, 'must be an object');
    }
    return value as Record<string, unknown>;
}

function onlyKeys(source: Record<string, unknown>, allowed: ReadonlySet<string>, path: string): void {
    for (const key of Object.keys(source)) {
        if (!allowed.has(key))
            invalid(`${path}.${key}`, 'is not part of cli-scan.v1');
    }
}

function string(value: unknown, path: string): string {
    if (typeof value !== 'string')
        return invalid(path, 'must be a string');
    return value;
}

function nonEmptyString(value: unknown, path: string): string {
    const result = string(value, path);
    if (result === '' || result.trim() !== result) {
        return invalid(path, 'must be a non-empty, unpadded string');
    }
    return result;
}

function optionalNonEmptyString(source: Record<string, unknown>, key: string, path: string): string | undefined {
    return source[key] === undefined ? undefined : nonEmptyString(source[key], path);
}

function nonNegativeInteger(value: unknown, path: string): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        return invalid(path, 'must be a non-negative safe integer');
    }
    return value;
}

function httpUrl(value: unknown, path: string): string {
    const result = nonEmptyString(value, path);
    try {
        const parsed = new URL(result);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return invalid(path, 'must use http or https');
        }
    }
    catch {
        return invalid(path, 'must be an absolute http(s) URL');
    }
    return result;
}

function timestamp(value: unknown, path: string): { text: string; epochMs: number } {
    const text = nonEmptyString(value, path);
    const epochMs = Date.parse(text);
    if (!Number.isFinite(epochMs) || new Date(epochMs).toISOString() !== text) {
        return invalid(path, 'must be a canonical ISO 8601 UTC timestamp');
    }
    return { text, epochMs };
}

function impact(value: unknown, path: string): AriadaImpact {
    if (typeof value !== 'string' || !IMPACT_SET.has(value)) {
        return invalid(path, `must be one of ${ARIADA_IMPACTS.join(', ')}`);
    }
    return value as AriadaImpact;
}

function finding(value: unknown, path: string, mappedDomain?: string): AriadaFinding {
    const source = record(value, path);
    const explicitDomain = optionalNonEmptyString(source, 'domain', `${path}.domain`);
    const domain = explicitDomain ?? mappedDomain;
    return {
        ...source,
        ruleId: nonEmptyString(source['ruleId'], `${path}.ruleId`),
        severity: impact(source['severity'], `${path}.severity`),
        message: string(source['message'], `${path}.message`),
        ...(domain === undefined ? {} : { domain }),
    };
}

function findings(value: unknown, path: string): AriadaFinding[] {
    if (Array.isArray(value)) {
        return value.map((entry: unknown, index: number) => finding(entry, `${path}[${index}]`));
    }
    const source = record(value, path);
    const result: AriadaFinding[] = [];
    for (const [domain, entries] of Object.entries(source)) {
        if (domain === '' || domain.trim() !== domain)
            invalid(path, 'domain keys must be non-empty and unpadded');
        if (!Array.isArray(entries))
            invalid(`${path}.${domain}`, 'must be an array');
        entries.forEach((entry: unknown, index: number) => result.push(finding(entry, `${path}.${domain}[${index}]`, domain)));
    }
    return result;
}

function impactCounts(value: unknown, path: string): AriadaImpactCounts {
    const source = record(value, path);
    onlyKeys(source, IMPACT_SET, path);
    return {
        critical: nonNegativeInteger(source['critical'], `${path}.critical`),
        serious: nonNegativeInteger(source['serious'], `${path}.serious`),
        moderate: nonNegativeInteger(source['moderate'], `${path}.moderate`),
        minor: nonNegativeInteger(source['minor'], `${path}.minor`),
    };
}

function exitCode(value: unknown, path: string): 0 | 1 {
    if (value !== 0 && value !== 1)
        return invalid(path, 'must be 0 or 1');
    return value as 0 | 1;
}

export function parseCliScan(input: unknown): CliScanReport {
    const source = record(decode(input), '$');
    onlyKeys(source, TOP_LEVEL_KEYS, '$');
    if (source['$schema'] !== CLI_SCAN_SCHEMA) {
        invalid('$.$schema', `must equal ${CLI_SCAN_SCHEMA}`);
    }
    const url = httpUrl(source['url'], '$.url');
    const scanId = optionalNonEmptyString(source, 'scanId', '$.scanId');
    const startedAt = timestamp(source['startedAt'], '$.startedAt');
    const completedAt = timestamp(source['completedAt'], '$.completedAt');
    const durationMs = nonNegativeInteger(source['durationMs'], '$.durationMs');
    const summarySource = record(source['summary'], '$.summary');
    onlyKeys(summarySource, new Set(['total', 'byImpact']), '$.summary');
    const summary = {
        total: nonNegativeInteger(summarySource['total'], '$.summary.total'),
        byImpact: impactCounts(summarySource['byImpact'], '$.summary.byImpact'),
    };
    const report = record(source['report'], '$.report');
    const flattened = findings(report['findings'], '$.report.findings');
    const parsedExitCode = exitCode(source['exitCode'], '$.exitCode');
    if (completedAt.epochMs < startedAt.epochMs)
        invalid('$.completedAt', 'must not precede $.startedAt');
    const actualDuration = completedAt.epochMs - startedAt.epochMs;
    if (durationMs !== actualDuration)
        invalid('$.durationMs', `must equal timestamp interval ${actualDuration}`);
    const reportUrl = report['url'] === undefined ? undefined : httpUrl(report['url'], '$.report.url');
    if (reportUrl !== undefined && reportUrl !== url)
        invalid('$.report.url', 'must match $.url');
    const reportScanId = optionalNonEmptyString(report, 'scanId', '$.report.scanId');
    if (scanId !== undefined && reportScanId !== undefined && scanId !== reportScanId) {
        invalid('$.report.scanId', 'must match $.scanId');
    }
    if (summary.total !== flattened.length) {
        invalid('$.summary.total', `must equal the ${flattened.length} report findings`);
    }
    const actualCounts: Record<AriadaImpact, number> = { critical: 0, serious: 0, moderate: 0, minor: 0 };
    flattened.forEach((entry) => { actualCounts[entry.severity] += 1; });
    for (const severity of ARIADA_IMPACTS) {
        if (summary.byImpact[severity] !== actualCounts[severity]) {
            invalid(`$.summary.byImpact.${severity}`, `must equal the ${actualCounts[severity]} report findings`);
        }
    }
    if (parsedExitCode === 1 && flattened.length === 0) {
        invalid('$.exitCode', 'cannot report violations when there are no findings');
    }
    return {
        $schema: CLI_SCAN_SCHEMA,
        url,
        ...(scanId === undefined ? {} : { scanId }),
        startedAt: startedAt.text,
        completedAt: completedAt.text,
        durationMs,
        summary,
        report,
        findings: flattened,
        exitCode: parsedExitCode,
    };
}
