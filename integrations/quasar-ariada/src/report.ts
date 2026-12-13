// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { QuasarAriadaError } from './errors.js';
import type { AriadaCliReport, AriadaFinding, AriadaSeverity, ElementReference, RegulatoryReference } from './types.js';

const SCHEMA = 'https://ariada.org/schemas/cli-scan.v1.json' as const;
const SEVERITIES: readonly AriadaSeverity[] = ['critical', 'serious', 'moderate', 'minor'];
const FRAMEWORKS: readonly RegulatoryReference['framework'][] = ['WCAG', 'EN 301 549', 'ADA', 'EAA', 'GDPR', 'Section 508'];
export function parseAriadaReportJson(text: string, expectedUrl?: string): AriadaCliReport {
    let value;
    try {
        value = JSON.parse(text);
    }
    catch (error) {
        throw reportError('Report is not valid JSON', error);
    }
    const root = record(value, '$');
    exactKeys(root, ['$schema', 'url', 'scanId', 'startedAt', 'completedAt', 'durationMs', 'summary', 'report', 'exitCode'], '$');
    if (string(root['$schema'], '$.$schema') !== SCHEMA)
        reportFailure('$.$schema must be the CLI scan v1 schema');
    const url = httpUrl(root['url'], '$.url');
    if (expectedUrl !== undefined && url !== expectedUrl)
        reportFailure('$.url does not match the scanned URL');
    const scanId = nonEmptyString(root['scanId'], '$.scanId');
    const startedAt = isoDate(root['startedAt'], '$.startedAt');
    const completedAt = isoDate(root['completedAt'], '$.completedAt');
    const durationMs = nonNegativeInteger(root['durationMs'], '$.durationMs');
    if (Date.parse(completedAt) - Date.parse(startedAt) !== durationMs) {
        reportFailure('$.durationMs does not match startedAt/completedAt');
    }
    const summary = parseSummary(root['summary']);
    const report = parseUnifiedReport(root['report']);
    const exitCode = root['exitCode'] as 0 | 1;
    if (exitCode !== 0 && exitCode !== 1)
        reportFailure('$.exitCode must be 0 or 1');
    if (report.scanId !== scanId || report.snapshot['scanId'] !== scanId) {
        reportFailure('Report scanId values are inconsistent');
    }
    if (report.url !== url || report.snapshot['url'] !== url)
        reportFailure('Report URL values are inconsistent');
    const findings = Object.values(report.findings).flat();
    if (summary.total !== findings.length)
        reportFailure('$.summary.total does not match findings');
    const actualCounts = {
        critical: 0,
        serious: 0,
        moderate: 0,
        minor: 0,
    };
    for (const finding of findings)
        actualCounts[finding.severity] += 1;
    for (const severity of SEVERITIES) {
        if (summary.byImpact[severity] !== actualCounts[severity]) {
            reportFailure(`$.summary.byImpact.${severity} does not match findings`);
        }
    }
    if (report.stats.totalViolations !== findings.length) {
        reportFailure('$.report.stats.totalViolations does not match findings');
    }
    return {
        $schema: SCHEMA,
        url,
        scanId,
        startedAt,
        completedAt,
        durationMs,
        summary,
        report,
        exitCode,
    };
}
function parseSummary(value: unknown): AriadaCliReport['summary'] {
    const summary = record(value, '$.summary');
    exactKeys(summary, ['total', 'byImpact'], '$.summary');
    const impacts = record(summary['byImpact'], '$.summary.byImpact');
    exactKeys(impacts, [...SEVERITIES], '$.summary.byImpact');
    return {
        total: nonNegativeInteger(summary['total'], '$.summary.total'),
        byImpact: {
            critical: nonNegativeInteger(impacts['critical'], '$.summary.byImpact.critical'),
            serious: nonNegativeInteger(impacts['serious'], '$.summary.byImpact.serious'),
            moderate: nonNegativeInteger(impacts['moderate'], '$.summary.byImpact.moderate'),
            minor: nonNegativeInteger(impacts['minor'], '$.summary.byImpact.minor'),
        },
    };
}
function parseUnifiedReport(value: unknown): AriadaCliReport['report'] {
    const report = record(value, '$.report');
    exactKeys(report, ['scanId', 'url', 'timestamp', 'snapshot', 'findings', 'conflicts', 'stats'], '$.report');
    const scanId = nonEmptyString(report['scanId'], '$.report.scanId');
    const url = httpUrl(report['url'], '$.report.url');
    const timestamp = nonNegativeNumber(report['timestamp'], '$.report.timestamp');
    const snapshot = parseSnapshot(report['snapshot']);
    const findingsRecord = record(report['findings'], '$.report.findings');
    const findings: Record<string, AriadaFinding[]> = {};
    for (const [domain, domainFindings] of Object.entries(findingsRecord)) {
        if (domain.length === 0)
            reportFailure('Finding domain keys must not be empty');
        findings[domain] = array(domainFindings, `$.report.findings.${domain}`).map((finding, index) => {
            const parsed = parseFinding(finding, `$.report.findings.${domain}[${index}]`);
            if (parsed.domain !== domain)
                reportFailure(`Finding domain does not match key ${domain}`);
            if (parsed.scanId !== scanId)
                reportFailure('Finding scanId does not match report scanId');
            return parsed;
        });
    }
    const conflicts = array(report['conflicts'], '$.report.conflicts').map((conflict, index) => {
        const parsed = parseConflict(conflict, `$.report.conflicts[${index}]`);
        if (parsed.scanId !== scanId)
            reportFailure('Conflict scanId does not match report scanId');
        return parsed;
    });
    const statsValue = record(report['stats'], '$.report.stats');
    exactKeys(statsValue, ['totalViolations', 'durationMs', 'analyzersRun', 'elementsScanned'], '$.report.stats');
    const stats = {
        totalViolations: nonNegativeInteger(statsValue['totalViolations'], '$.report.stats.totalViolations'),
        durationMs: nonNegativeNumber(statsValue['durationMs'], '$.report.stats.durationMs'),
        analyzersRun: stringArray(statsValue['analyzersRun'], '$.report.stats.analyzersRun'),
        elementsScanned: nonNegativeInteger(statsValue['elementsScanned'], '$.report.stats.elementsScanned'),
    };
    if (snapshot['scanId'] !== scanId || snapshot['url'] !== url) {
        reportFailure('Snapshot scanId or URL does not match unified report');
    }
    return { scanId, url, timestamp, snapshot, findings, conflicts, stats };
}
function parseSnapshot(value: unknown): Record<string, unknown> {
    const snapshot = record(value, '$.report.snapshot');
    exactKeys(snapshot, ['scanId', 'url', 'timestamp', 'axTree', 'domOutline', 'perfMetrics', 'networkResources', 'timings'], '$.report.snapshot', ['screenshot']);
    const scanId = nonEmptyString(snapshot['scanId'], '$.report.snapshot.scanId');
    const url = httpUrl(snapshot['url'], '$.report.snapshot.url');
    const timestamp = nonNegativeNumber(snapshot['timestamp'], '$.report.snapshot.timestamp');
    const axTree = array(snapshot['axTree'], '$.report.snapshot.axTree').map((node, index) => parseAxNode(node, `$.report.snapshot.axTree[${index}]`));
    const domOutline = array(snapshot['domOutline'], '$.report.snapshot.domOutline').map((node, index) => {
        const path = `$.report.snapshot.domOutline[${index}]`;
        const entry = record(node, path);
        exactKeys(entry, ['backendNodeId', 'nodeName', 'selector'], path, ['frameId']);
        return {
            backendNodeId: nonNegativeInteger(entry['backendNodeId'], `${path}.backendNodeId`),
            nodeName: nonEmptyString(entry['nodeName'], `${path}.nodeName`),
            selector: string(entry['selector'], `${path}.selector`),
            ...(entry['frameId'] === undefined ? {} : { frameId: string(entry['frameId'], `${path}.frameId`) }),
        };
    });
    const perfInput = record(snapshot['perfMetrics'], '$.report.snapshot.perfMetrics');
    const perfMetrics: Record<string, number> = {};
    for (const [key, metric] of Object.entries(perfInput)) {
        perfMetrics[key] = finiteNumber(metric, `$.report.snapshot.perfMetrics.${key}`);
    }
    const networkResources = array(snapshot['networkResources'], '$.report.snapshot.networkResources').map((resource, index) => {
        const path = `$.report.snapshot.networkResources[${index}]`;
        const entry = record(resource, path);
        exactKeys(entry, ['url'], path, ['status', 'mimeType', 'size']);
        return {
            url: string(entry['url'], `${path}.url`),
            ...(entry['status'] === undefined ? {} : { status: nonNegativeInteger(entry['status'], `${path}.status`) }),
            ...(entry['mimeType'] === undefined ? {} : { mimeType: string(entry['mimeType'], `${path}.mimeType`) }),
            ...(entry['size'] === undefined ? {} : { size: nonNegativeNumber(entry['size'], `${path}.size`) }),
        };
    });
    const timingInput = record(snapshot['timings'], '$.report.snapshot.timings');
    exactKeys(timingInput, ['navigationMs', 'axTreeMs', 'domMs', 'totalMs'], '$.report.snapshot.timings');
    const timings = {
        navigationMs: nonNegativeNumber(timingInput['navigationMs'], '$.report.snapshot.timings.navigationMs'),
        axTreeMs: nonNegativeNumber(timingInput['axTreeMs'], '$.report.snapshot.timings.axTreeMs'),
        domMs: nonNegativeNumber(timingInput['domMs'], '$.report.snapshot.timings.domMs'),
        totalMs: nonNegativeNumber(timingInput['totalMs'], '$.report.snapshot.timings.totalMs'),
    };
    if (snapshot['screenshot'] !== undefined)
        parseSerializedBytes(snapshot['screenshot']);
    return {
        scanId,
        url,
        timestamp,
        axTree,
        domOutline,
        perfMetrics,
        networkResources,
        timings,
        ...(snapshot['screenshot'] === undefined ? {} : { screenshot: snapshot['screenshot'] }),
    };
}
function parseAxNode(value: unknown, path: string): Record<string, unknown> {
    const node = record(value, path);
    exactKeys(node, ['nodeId'], path, [
        'backendDOMNodeId',
        'role',
        'chromeRole',
        'name',
        'description',
        'value',
        'properties',
        'parentId',
        'childIds',
        'ignored',
        'ignoredReasons',
        'frameId',
    ]);
    const output: Record<string, unknown> = { nodeId: nonEmptyString(node['nodeId'], `${path}.nodeId`) };
    if (node['backendDOMNodeId'] !== undefined) {
        output['backendDOMNodeId'] = nonNegativeInteger(node['backendDOMNodeId'], `${path}.backendDOMNodeId`);
    }
    for (const key of ['role', 'chromeRole', 'name', 'description', 'value']) {
        if (node[key] === undefined)
            continue;
        output[key] = parseAxValue(node[key], `${path}.${key}`);
    }
    if (node['properties'] !== undefined) {
        output['properties'] = array(node['properties'], `${path}.properties`).map((property, index) => parseAxProperty(property, `${path}.properties[${index}]`));
    }
    if (node['parentId'] !== undefined)
        output['parentId'] = nonEmptyString(node['parentId'], `${path}.parentId`);
    if (node['childIds'] !== undefined)
        output['childIds'] = stringArray(node['childIds'], `${path}.childIds`);
    if (node['ignored'] !== undefined)
        output['ignored'] = boolean(node['ignored'], `${path}.ignored`);
    if (node['ignoredReasons'] !== undefined) {
        output['ignoredReasons'] = array(node['ignoredReasons'], `${path}.ignoredReasons`).map((reason, index) => parseAxProperty(reason, `${path}.ignoredReasons[${index}]`));
    }
    if (node['frameId'] !== undefined)
        output['frameId'] = string(node['frameId'], `${path}.frameId`);
    return output;
}
function parseAxProperty(value: unknown, path: string): { name: string; value: Record<string, unknown> } {
    const property = record(value, path);
    exactKeys(property, ['name', 'value'], path);
    return {
        name: nonEmptyString(property['name'], `${path}.name`),
        value: parseAxValue(property['value'], `${path}.value`),
    };
}
function parseAxValue(value: unknown, path: string, depth: number = 0): Record<string, unknown> {
    if (depth > 12)
        reportFailure(`${path} exceeds the AX value nesting limit`);
    const axValue = record(value, path);
    exactKeys(axValue, ['type'], path, ['value', 'relatedNodes', 'sources']);
    const output: Record<string, unknown> = { type: nonEmptyString(axValue['type'], `${path}.type`) };
    if (axValue['value'] !== undefined)
        output['value'] = axValue['value'];
    if (axValue['relatedNodes'] !== undefined) {
        output['relatedNodes'] = array(axValue['relatedNodes'], `${path}.relatedNodes`).map((related, index) => {
            const relatedPath = `${path}.relatedNodes[${index}]`;
            const relatedNode = record(related, relatedPath);
            exactKeys(relatedNode, ['backendDOMNodeId'], relatedPath, ['idref', 'text']);
            return {
                backendDOMNodeId: nonNegativeInteger(relatedNode['backendDOMNodeId'], `${relatedPath}.backendDOMNodeId`),
                ...(relatedNode['idref'] === undefined ? {} : { idref: string(relatedNode['idref'], `${relatedPath}.idref`) }),
                ...(relatedNode['text'] === undefined ? {} : { text: string(relatedNode['text'], `${relatedPath}.text`) }),
            };
        });
    }
    if (axValue['sources'] !== undefined) {
        output['sources'] = array(axValue['sources'], `${path}.sources`).map((source, index) => {
            const sourcePath = `${path}.sources[${index}]`;
            const sourceValue = record(source, sourcePath);
            exactKeys(sourceValue, ['type'], sourcePath, [
                'value',
                'attribute',
                'attributeValue',
                'superseded',
                'nativeSource',
                'nativeSourceValue',
                'invalid',
                'invalidReason',
            ]);
            return {
                type: nonEmptyString(sourceValue['type'], `${sourcePath}.type`),
                ...(sourceValue['value'] === undefined
                    ? {}
                    : { value: parseAxValue(sourceValue['value'], `${sourcePath}.value`, depth + 1) }),
                ...(sourceValue['attribute'] === undefined
                    ? {}
                    : { attribute: string(sourceValue['attribute'], `${sourcePath}.attribute`) }),
                ...(sourceValue['attributeValue'] === undefined
                    ? {}
                    : { attributeValue: parseAxValue(sourceValue['attributeValue'], `${sourcePath}.attributeValue`, depth + 1) }),
                ...(sourceValue['superseded'] === undefined
                    ? {}
                    : { superseded: boolean(sourceValue['superseded'], `${sourcePath}.superseded`) }),
                ...(sourceValue['nativeSource'] === undefined
                    ? {}
                    : { nativeSource: string(sourceValue['nativeSource'], `${sourcePath}.nativeSource`) }),
                ...(sourceValue['nativeSourceValue'] === undefined
                    ? {}
                    : { nativeSourceValue: parseAxValue(sourceValue['nativeSourceValue'], `${sourcePath}.nativeSourceValue`, depth + 1) }),
                ...(sourceValue['invalid'] === undefined
                    ? {}
                    : { invalid: boolean(sourceValue['invalid'], `${sourcePath}.invalid`) }),
                ...(sourceValue['invalidReason'] === undefined
                    ? {}
                    : { invalidReason: string(sourceValue['invalidReason'], `${sourcePath}.invalidReason`) }),
            };
        });
    }
    return output;
}
function parseFinding(value: unknown, path: string, extraKeys: string[] = []): AriadaFinding {
    const finding = record(value, path);
    exactKeys(finding, ['id', 'scanId', 'domain', 'ruleId', 'severity', 'element', 'message'], path, ['criterion', 'wcagMapping', 'regulatoryMapping', 'fingerprint', 'confidence', ...extraKeys]);
    const severity = string(finding['severity'], `${path}.severity`) as AriadaSeverity;
    if (!SEVERITIES.includes(severity))
        reportFailure(`${path}.severity is unsupported`);
    return {
        id: nonEmptyString(finding['id'], `${path}.id`),
        scanId: nonEmptyString(finding['scanId'], `${path}.scanId`),
        domain: nonEmptyString(finding['domain'], `${path}.domain`),
        ruleId: nonEmptyString(finding['ruleId'], `${path}.ruleId`),
        severity: severity,
        element: parseElement(finding['element'], `${path}.element`),
        message: string(finding['message'], `${path}.message`),
        ...(finding['criterion'] === undefined ? {} : { criterion: string(finding['criterion'], `${path}.criterion`) }),
        ...(finding['wcagMapping'] === undefined
            ? {}
            : { wcagMapping: stringArray(finding['wcagMapping'], `${path}.wcagMapping`) }),
        ...(finding['regulatoryMapping'] === undefined
            ? {}
            : {
                regulatoryMapping: array(finding['regulatoryMapping'], `${path}.regulatoryMapping`).map((entry, index) => parseRegulatoryReference(entry, `${path}.regulatoryMapping[${index}]`)),
            }),
        ...(finding['fingerprint'] === undefined
            ? {}
            : { fingerprint: nonEmptyString(finding['fingerprint'], `${path}.fingerprint`) }),
        ...(finding['confidence'] === undefined
            ? {}
            : { confidence: boundedNumber(finding['confidence'], `${path}.confidence`, 0, 1) }),
    };
}
function parseConflict(value: unknown, path: string): AriadaFinding & {
    conflictingDomains: string[];
    participants: ElementReference[];
    remediation?: string;
} {
    const input = record(value, path);
    const finding = parseFinding(input, path, ['conflictingDomains', 'participants', 'remediation']);
    return {
        ...finding,
        conflictingDomains: stringArray(input['conflictingDomains'], `${path}.conflictingDomains`),
        participants: array(input['participants'], `${path}.participants`).map((entry, index) => parseElement(entry, `${path}.participants[${index}]`)),
        ...(input['remediation'] === undefined
            ? {}
            : { remediation: string(input['remediation'], `${path}.remediation`) }),
    };
}
function parseElement(value: unknown, path: string): ElementReference {
    const element = record(value, path);
    exactKeys(element, ['selector'], path, ['backendNodeId', 'role', 'name']);
    return {
        selector: string(element['selector'], `${path}.selector`),
        ...(element['backendNodeId'] === undefined
            ? {}
            : { backendNodeId: nonNegativeInteger(element['backendNodeId'], `${path}.backendNodeId`) }),
        ...(element['role'] === undefined ? {} : { role: string(element['role'], `${path}.role`) }),
        ...(element['name'] === undefined ? {} : { name: string(element['name'], `${path}.name`) }),
    };
}
function parseRegulatoryReference(value: unknown, path: string): RegulatoryReference {
    const reference = record(value, path);
    exactKeys(reference, ['framework', 'code'], path);
    const framework = string(reference['framework'], `${path}.framework`) as RegulatoryReference['framework'];
    if (!FRAMEWORKS.includes(framework)) {
        reportFailure(`${path}.framework is unsupported`);
    }
    return { framework: framework, code: nonEmptyString(reference['code'], `${path}.code`) };
}
function parseSerializedBytes(value: unknown): void {
    const bytes = record(value, '$.report.snapshot.screenshot') as Record<string, number>;
    for (const [key, byte] of Object.entries(bytes)) {
        if (!/^\d+$/.test(key) || !Number.isSafeInteger(byte) || byte < 0 || byte > 255) {
            reportFailure('$.report.snapshot.screenshot is not serialized bytes');
        }
    }
}
function exactKeys(value: Record<string, unknown>, required: string[], path: string, optional: string[] = []): void {
    const allowed = new Set([...required, ...optional]);
    for (const key of required) {
        if (!Object.hasOwn(value, key))
            reportFailure(`${path}.${key} is required`);
    }
    for (const key of Object.keys(value)) {
        if (!allowed.has(key))
            reportFailure(`${path}.${key} is not allowed`);
    }
}
function record(value: unknown, path: string): Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        reportFailure(`${path} must be an object`);
    return value as Record<string, unknown>;
}
function array(value: unknown, path: string): unknown[] {
    if (!Array.isArray(value))
        reportFailure(`${path} must be an array`);
    return value;
}
function string(value: unknown, path: string): string {
    if (typeof value !== 'string')
        reportFailure(`${path} must be a string`);
    return value;
}
function nonEmptyString(value: unknown, path: string): string {
    const parsed = string(value, path);
    if (parsed.length === 0)
        reportFailure(`${path} must not be empty`);
    return parsed;
}
function stringArray(value: unknown, path: string): string[] {
    return array(value, path).map((entry, index) => string(entry, `${path}[${index}]`));
}
function boolean(value: unknown, path: string): boolean {
    if (typeof value !== 'boolean')
        reportFailure(`${path} must be a boolean`);
    return value;
}
function finiteNumber(value: unknown, path: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value))
        reportFailure(`${path} must be a finite number`);
    return value;
}
function nonNegativeNumber(value: unknown, path: string): number {
    const parsed = finiteNumber(value, path);
    if (parsed < 0)
        reportFailure(`${path} must be non-negative`);
    return parsed;
}
function nonNegativeInteger(value: unknown, path: string): number {
    const parsed = nonNegativeNumber(value, path);
    if (!Number.isSafeInteger(parsed))
        reportFailure(`${path} must be a safe integer`);
    return parsed;
}
function boundedNumber(value: unknown, path: string, minimum: number, maximum: number): number {
    const parsed = finiteNumber(value, path);
    if (parsed < minimum || parsed > maximum)
        reportFailure(`${path} is outside its allowed range`);
    return parsed;
}
function isoDate(value: unknown, path: string): string {
    const parsed = string(value, path);
    const date = new Date(parsed);
    if (Number.isNaN(date.valueOf()) || date.toISOString() !== parsed)
        reportFailure(`${path} must be a canonical ISO date`);
    return parsed;
}
function httpUrl(value: unknown, path: string): string {
    const parsed = string(value, path);
    let url: URL;
    try {
        url = new URL(parsed);
    }
    catch {
        reportFailure(`${path} must be an absolute URL`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:')
        reportFailure(`${path} must use HTTP(S)`);
    return url.href;
}
function reportError(message: string, cause?: unknown): QuasarAriadaError {
    return new QuasarAriadaError('E_REPORT', message, cause === undefined ? undefined : { cause });
}
function reportFailure(message: string): never {
    throw reportError(message);
}