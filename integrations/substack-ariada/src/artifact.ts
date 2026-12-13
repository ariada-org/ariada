// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/artifact.js` and `dist/artifact.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import {
    ARIADA_SEVERITIES,
    CLI_SCAN_V1_SCHEMA,
    type AriadaSeverity,
    type CliScanV1Artifact,
    type NormalizedFinding,
    type ParsedCliScanV1
} from './contracts.js';

const MAX_ARTIFACT_BYTES = 10 * 1024 * 1024;
const ROOT_KEYS = [
    '$schema',
    'url',
    'scanId',
    'startedAt',
    'completedAt',
    'durationMs',
    'summary',
    'report',
    'exitCode'
] as const;
const SUMMARY_KEYS = ['total', 'byImpact'] as const;
export class CliScanArtifactError extends Error {
    override readonly name = 'CliScanArtifactError';
}
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function requireRecord(value: unknown, path: string): Record<string, unknown> {
    if (!isRecord(value)) {
        throw new CliScanArtifactError(`${path} must be an object.`);
    }
    return value;
}
function requireNonEmptyString(value: unknown, path: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new CliScanArtifactError(`${path} must be a non-empty string.`);
    }
    return value;
}
function requireCount(value: unknown, path: string): number {
    if (!Number.isSafeInteger(value) || (value as number) < 0) {
        throw new CliScanArtifactError(`${path} must be a non-negative safe integer.`);
    }
    return value as number;
}
function assertExactKeys(value: Record<string, unknown>, expected: readonly string[], path: string): void {
    const actual = Object.keys(value).sort((left, right) => left.localeCompare(right, 'en'));
    const required = [...expected].sort((left, right) => left.localeCompare(right, 'en'));
    if (actual.length !== required.length ||
        actual.some((key, index) => key !== required[index])) {
        throw new CliScanArtifactError(`${path} must contain exactly: ${required.join(', ')}.`);
    }
}
function isSeverity(value: unknown): value is AriadaSeverity {
    return ARIADA_SEVERITIES.some((severity) => severity === value);
}
function compareText(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}
function requireCanonicalTimestamp(value: unknown, path: string): number {
    const text = requireNonEmptyString(value, path);
    const timestamp = Date.parse(text);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== text) {
        throw new CliScanArtifactError(`${path} must be a canonical ISO-8601 UTC timestamp.`);
    }
    return timestamp;
}
function readSelector(finding: Record<string, unknown>, path: string): string | undefined {
    if ('selector' in finding) {
        return requireNonEmptyString(finding.selector, `${path}.selector`);
    }
    if (!('element' in finding))
        return undefined;
    const element = requireRecord(finding.element, `${path}.element`);
    if (!('selector' in element))
        return undefined;
    return requireNonEmptyString(element.selector, `${path}.element.selector`);
}
function groupedFindings(source: unknown): readonly (readonly [string, unknown])[] {
    if (Array.isArray(source)) {
        return [['default', source]];
    }
    if (isRecord(source)) {
        return Object.entries(source).sort(([left], [right]) => compareText(left, right));
    }
    throw new CliScanArtifactError('report.findings must be an array or an object of arrays.');
}
function normalizeFinding(group: string, entry: unknown, index: number): NormalizedFinding {
    const path = `report.findings.${group}[${index}]`;
    const finding = requireRecord(entry, path);
    const severity = finding.severity;
    if (!isSeverity(severity)) {
        throw new CliScanArtifactError(`${path}.severity must be one of: ${ARIADA_SEVERITIES.join(', ')}.`);
    }
    const selector = readSelector(finding, path);
    return {
        group,
        ruleId: requireNonEmptyString(finding.ruleId, `${path}.ruleId`),
        severity,
        message: requireNonEmptyString(finding.message, `${path}.message`),
        ...(selector === undefined ? {} : { selector })
    };
}
function compareFindings(left: NormalizedFinding, right: NormalizedFinding): number {
    return compareText(left.group, right.group) ||
        compareText(left.ruleId, right.ruleId) ||
        compareText(left.severity, right.severity) ||
        compareText(left.message, right.message) ||
        compareText(left.selector ?? '', right.selector ?? '');
}
function normalizeFindings(report: Record<string, unknown>): NormalizedFinding[] {
    const findings: NormalizedFinding[] = [];
    for (const [group, entries] of groupedFindings(report.findings)) {
        if (group.trim().length === 0) {
            throw new CliScanArtifactError('report.findings group names must not be empty.');
        }
        if (!Array.isArray(entries)) {
            throw new CliScanArtifactError(`report.findings.${group} must be an array.`);
        }
        for (const [index, entry] of entries.entries()) {
            findings.push(normalizeFinding(group, entry, index));
        }
    }
    return findings.sort(compareFindings);
}
function parseUnknownJson(value: unknown): unknown {
    if (typeof value !== 'string')
        return value;
    if (Buffer.byteLength(value, 'utf8') > MAX_ARTIFACT_BYTES) {
        throw new CliScanArtifactError(`Ariada artifact exceeds ${MAX_ARTIFACT_BYTES} bytes.`);
    }
    try {
        return JSON.parse(value);
    }
    catch (error) {
        throw new CliScanArtifactError(`Ariada artifact is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
}
export function parseCliScanV1(input: string | unknown, expectedUrl?: string): ParsedCliScanV1 {
    const root = requireRecord(parseUnknownJson(input), 'artifact');
    assertExactKeys(root, ROOT_KEYS, 'artifact');
    if (root.$schema !== CLI_SCAN_V1_SCHEMA) {
        throw new CliScanArtifactError(`artifact.$schema must be ${CLI_SCAN_V1_SCHEMA}.`);
    }
    const url = requireNonEmptyString(root.url, 'artifact.url');
    if (expectedUrl !== undefined && url !== expectedUrl) {
        throw new CliScanArtifactError('artifact.url does not match the requested URL.');
    }
    const scanId = requireNonEmptyString(root.scanId, 'artifact.scanId');
    const startedAt = requireNonEmptyString(root.startedAt, 'artifact.startedAt');
    const completedAt = requireNonEmptyString(root.completedAt, 'artifact.completedAt');
    const startedTimestamp = requireCanonicalTimestamp(startedAt, 'artifact.startedAt');
    const completedTimestamp = requireCanonicalTimestamp(completedAt, 'artifact.completedAt');
    const durationMs = requireCount(root.durationMs, 'artifact.durationMs');
    if (completedTimestamp - startedTimestamp !== durationMs) {
        throw new CliScanArtifactError('artifact.durationMs must equal completedAt minus startedAt.');
    }
    if (root.exitCode !== 0 && root.exitCode !== 1) {
        throw new CliScanArtifactError('artifact.exitCode must be 0 or 1.');
    }
    const summary = requireRecord(root.summary, 'artifact.summary');
    assertExactKeys(summary, SUMMARY_KEYS, 'artifact.summary');
    const total = requireCount(summary.total, 'artifact.summary.total');
    const byImpact = requireRecord(summary.byImpact, 'artifact.summary.byImpact');
    assertExactKeys(byImpact, ARIADA_SEVERITIES, 'artifact.summary.byImpact');
    const report = requireRecord(root.report, 'artifact.report');
    if ('url' in report && report.url !== url) {
        throw new CliScanArtifactError('artifact.report.url does not match artifact.url.');
    }
    if ('scanId' in report && report.scanId !== scanId) {
        throw new CliScanArtifactError('artifact.report.scanId does not match artifact.scanId.');
    }
    const findings = normalizeFindings(report);
    if (total !== findings.length) {
        throw new CliScanArtifactError('artifact.summary.total does not match the validated finding count.');
    }
    const actualByImpact = {
        critical: 0,
        serious: 0,
        moderate: 0,
        minor: 0
    };
    for (const finding of findings)
        actualByImpact[finding.severity] += 1;
    for (const severity of ARIADA_SEVERITIES) {
        const declared = requireCount(byImpact[severity], `artifact.summary.byImpact.${severity}`);
        if (declared !== actualByImpact[severity]) {
            throw new CliScanArtifactError(`artifact.summary.byImpact.${severity} does not match validated findings.`);
        }
    }
    const artifact: CliScanV1Artifact = {
        $schema: CLI_SCAN_V1_SCHEMA,
        url,
        scanId,
        startedAt,
        completedAt,
        durationMs,
        summary: { total, byImpact: actualByImpact },
        report,
        exitCode: root.exitCode as 0 | 1
    };
    return { artifact, findings, raw: root };
}
