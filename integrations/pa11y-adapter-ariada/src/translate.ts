// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/translate.js` and `dist/translate.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { PageResult, Pa11yIssue, Pa11yIssueType, Pa11yIssueTypeCode } from './contracts.js';
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function optionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.length > 0 ? value : undefined;
}
function compareText(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}
function severityToPa11y(severity: string): { type: Pa11yIssueType; typeCode: Pa11yIssueTypeCode } {
    switch (severity) {
        case 'critical':
        case 'serious':
            return { type: 'error', typeCode: 1 };
        case 'minor':
            return { type: 'notice', typeCode: 3 };
        case 'moderate':
        default:
            return { type: 'warning', typeCode: 2 };
    }
}
function readStringArray(value: unknown): string[] | undefined {
    if (!Array.isArray(value)) {
        return undefined;
    }
    const strings = value.filter((item) => typeof item === 'string');
    return strings.length > 0 ? [...strings].sort(compareText) : undefined;
}
function readRegulatoryMappings(value: unknown): { framework: string; code: string }[] | undefined {
    if (!Array.isArray(value)) {
        return undefined;
    }
    const mappings = value.flatMap((item) => {
        if (!isRecord(item)) {
            return [];
        }
        const framework = optionalString(item['framework']);
        const code = optionalString(item['code']);
        return framework !== undefined && code !== undefined
            ? [{ framework, code }]
            : [];
    });
    mappings.sort((left, right) => compareText(left.framework, right.framework) || compareText(left.code, right.code));
    return mappings.length > 0 ? mappings : undefined;
}
function contextForFinding(finding: Record<string, unknown>, element: Record<string, unknown>): string {
    const supplied = optionalString(finding['context']) ?? optionalString(element['html']);
    if (supplied !== undefined) {
        return supplied;
    }
    const role = optionalString(element['role']);
    const name = optionalString(element['name']);
    if (role !== undefined && name !== undefined) {
        return `${role} "${name}"`;
    }
    return role ?? (name === undefined ? '' : `"${name}"`);
}
function flattenFindings(value: unknown): Record<string, unknown>[] {
    if (value === undefined) {
        return [];
    }
    if (Array.isArray(value)) {
        if (!value.every(isRecord)) {
            throw new Error('Ariada report.findings must contain finding objects');
        }
        return value;
    }
    if (!isRecord(value)) {
        throw new Error('Ariada report.findings must be an array or object of arrays');
    }
    const findings: Record<string, unknown>[] = [];
    for (const key of Object.keys(value).sort(compareText)) {
        const group = value[key];
        if (!Array.isArray(group) || !group.every(isRecord)) {
            throw new Error(`Ariada report.findings.${key} must be an array of objects`);
        }
        findings.push(...group);
    }
    return findings;
}
export function sortPa11yIssues(issues: readonly Pa11yIssue[]): Pa11yIssue[] {
    return [...issues].sort((left, right) => left.typeCode - right.typeCode ||
        compareText(left.code, right.code) ||
        compareText(left.selector, right.selector) ||
        compareText(left.message, right.message));
}
function translateFinding(finding: Record<string, unknown>, pageUrl: string, reportScanId: string | undefined): Pa11yIssue {
    const element: Record<string, unknown> = isRecord(finding['element']) ? finding['element'] : {};
    const code = optionalString(finding['ruleId']) ??
        optionalString(finding['rule_id']) ??
        'ariada/unknown';
    const severity = optionalString(finding['severity']) ?? 'moderate';
    const { type, typeCode } = severityToPa11y(severity);
    const extras: Record<string, unknown> = {
        runner: 'ariada',
        pageUrl,
        severity
    };
    const findingId = optionalString(finding['id']);
    const scanId = optionalString(finding['scanId']) ?? reportScanId;
    const domain = optionalString(finding['domain']);
    const criterion = optionalString(finding['criterion']);
    const wcagMapping = readStringArray(finding['wcagMapping']);
    const regulatoryMapping = readRegulatoryMappings(finding['regulatoryMapping']);
    const fingerprint = optionalString(finding['fingerprint']);
    const confidence = typeof finding['confidence'] === 'number' &&
        Number.isFinite(finding['confidence'])
        ? finding['confidence']
        : undefined;
    if (findingId !== undefined)
        extras['findingId'] = findingId;
    if (scanId !== undefined)
        extras['scanId'] = scanId;
    if (domain !== undefined)
        extras['domain'] = domain;
    if (criterion !== undefined)
        extras['criterion'] = criterion;
    if (wcagMapping !== undefined)
        extras['wcagMapping'] = wcagMapping;
    if (regulatoryMapping !== undefined) {
        extras['regulatoryMapping'] = regulatoryMapping;
    }
    if (fingerprint !== undefined)
        extras['fingerprint'] = fingerprint;
    if (confidence !== undefined)
        extras['confidence'] = confidence;
    return {
        code,
        type,
        typeCode,
        message: optionalString(finding['message']) ?? `Ariada finding for ${code}`,
        context: contextForFinding(finding, element),
        selector: optionalString(element['selector']) ??
            optionalString(finding['selector']) ??
            '',
        runnerExtras: extras
    };
}
export function translateAriadaEnvelope(value: unknown, fallbackUrl: string): PageResult {
    if (!isRecord(value)) {
        throw new Error('Ariada scan artifact must contain a JSON object');
    }
    const report: Record<string, unknown> = isRecord(value['report']) ? value['report'] : value;
    const pageUrl = optionalString(value['url']) ?? optionalString(report['url']) ?? fallbackUrl;
    const reportScanId = optionalString(report['scanId']) ?? optionalString(value['scanId']);
    const issues = flattenFindings(report['findings']).map((finding) => translateFinding(finding, pageUrl, reportScanId));
    return { pageUrl, issues: sortPa11yIssues(issues) };
}
