// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada-json.js` and `dist/ariada-json.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { ARIADA_SCAN_SCHEMA, SEVERITIES, type AriadaElement, type AriadaFinding, type AriadaImpactCounts, type AriadaRegulatoryReference, type AriadaScanEnvelope, type Severity } from "./contracts.js";
import { IonicAriadaError } from "./errors.js";

const REGULATORY_FRAMEWORKS = ["WCAG", "EN 301 549", "ADA", "EAA", "GDPR", "Section 508"];
const FINDING_KEYS = [
  "id",
  "scanId",
  "domain",
  "ruleId",
  "severity",
  "element",
  "message",
  "criterion",
  "wcagMapping",
  "regulatoryMapping",
  "fingerprint",
  "confidence",
];

function invalid(path: string, expectation: string): never {
  throw new IonicAriadaError("INVALID_ARIADA_JSON", `${path} ${expectation}`);
}

function asRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return invalid(path, "must be an object");
  }
  return value as Record<string, unknown>;
}

function assertOnlyKeys(record: Record<string, unknown>, keys: readonly string[], path: string): void {
  const allowed = new Set(keys);
  const unexpected = Object.keys(record).filter((key) => !allowed.has(key));
  if (unexpected.length > 0) {
    invalid(path, `contains unexpected key(s): ${unexpected.join(", ")}`);
  }
}

function nonEmptyString(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0) {
    return invalid(path, "must be a non-empty string");
  }
  return value;
}

function optionalString(value: unknown, path: string): string | undefined {
  return value === undefined ? undefined : nonEmptyString(value, path);
}

function finiteNumber(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return invalid(path, "must be a finite number");
  }
  return value;
}

function nonNegativeInteger(value: unknown, path: string): number {
  const number = finiteNumber(value, path);
  if (!Number.isSafeInteger(number) || number < 0) {
    return invalid(path, "must be a non-negative safe integer");
  }
  return number;
}

function stringArray(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) {
    return invalid(path, "must be an array");
  }
  return value.map((item, index) => nonEmptyString(item, `${path}[${index}]`));
}

function optionalStringArray(value: unknown, path: string): string[] | undefined {
  return value === undefined ? undefined : stringArray(value, path);
}

function parseSeverity(value: unknown, path: string): Severity {
  if (typeof value !== "string" || !SEVERITIES.includes(value as Severity)) {
    return invalid(path, `must be one of: ${SEVERITIES.join(", ")}`);
  }
  return value as Severity;
}

function parseElement(value: unknown, path: string): AriadaElement {
  const element = asRecord(value, path);
  assertOnlyKeys(element, ["selector", "backendNodeId", "role", "name"], path);
  const backendNodeId = element.backendNodeId;
  return {
    selector: typeof element.selector === "string" ? element.selector : invalid(`${path}.selector`, "must be a string"),
    backendNodeId: backendNodeId === undefined ? undefined : nonNegativeInteger(backendNodeId, `${path}.backendNodeId`),
    role: optionalString(element.role, `${path}.role`),
    name: optionalString(element.name, `${path}.name`),
  };
}

function parseRegulatoryReferences(value: unknown, path: string): AriadaRegulatoryReference[] | undefined {
  if (value === undefined)
    return undefined;
  if (!Array.isArray(value))
    return invalid(path, "must be an array");
  return value.map((item, index) => {
    const itemPath = `${path}[${index}]`;
    const reference = asRecord(item, itemPath);
    assertOnlyKeys(reference, ["framework", "code"], itemPath);
    const framework = nonEmptyString(reference.framework, `${itemPath}.framework`);
    if (!REGULATORY_FRAMEWORKS.includes(framework)) {
      return invalid(`${itemPath}.framework`, "is not a supported Ariada regulatory framework");
    }
    return {
      framework: framework as AriadaRegulatoryReference["framework"],
      code: nonEmptyString(reference.code, `${itemPath}.code`),
    };
  });
}

function parseFinding(value: unknown, path: string, scanId: string): AriadaFinding {
  const finding = asRecord(value, path);
  assertOnlyKeys(finding, FINDING_KEYS, path);
  const findingScanId = nonEmptyString(finding.scanId, `${path}.scanId`);
  if (findingScanId !== scanId) {
    invalid(`${path}.scanId`, "must equal the envelope scanId");
  }
  return {
    id: nonEmptyString(finding.id, `${path}.id`),
    scanId: findingScanId,
    domain: nonEmptyString(finding.domain, `${path}.domain`),
    ruleId: nonEmptyString(finding.ruleId, `${path}.ruleId`),
    severity: parseSeverity(finding.severity, `${path}.severity`),
    element: parseElement(finding.element, `${path}.element`),
    message: nonEmptyString(finding.message, `${path}.message`),
    criterion: optionalString(finding.criterion, `${path}.criterion`),
    wcagMapping: optionalStringArray(finding.wcagMapping, `${path}.wcagMapping`),
    regulatoryMapping: parseRegulatoryReferences(finding.regulatoryMapping, `${path}.regulatoryMapping`),
    fingerprint: optionalString(finding.fingerprint, `${path}.fingerprint`),
    confidence: finding.confidence === undefined ? undefined : finiteNumber(finding.confidence, `${path}.confidence`),
  };
}

function parseFindings(value: unknown, scanId: string): AriadaFinding[] {
  if (Array.isArray(value)) {
    return value.map((finding, index) => parseFinding(finding, `report.findings[${index}]`, scanId));
  }
  const groups = asRecord(value, "report.findings");
  return Object.entries(groups).flatMap(([domain, findings]) => {
    if (!Array.isArray(findings)) {
      return invalid(`report.findings.${domain}`, "must be an array");
    }
    return findings.map((finding, index) => parseFinding(finding, `report.findings.${domain}[${index}]`, scanId));
  });
}

function parseCounts(value: unknown): AriadaImpactCounts {
  const counts = asRecord(value, "summary.byImpact");
  assertOnlyKeys(counts, SEVERITIES, "summary.byImpact");
  return {
    critical: nonNegativeInteger(counts.critical, "summary.byImpact.critical"),
    serious: nonNegativeInteger(counts.serious, "summary.byImpact.serious"),
    moderate: nonNegativeInteger(counts.moderate, "summary.byImpact.moderate"),
    minor: nonNegativeInteger(counts.minor, "summary.byImpact.minor"),
  };
}

function assertHttpUrl(value: string, path: string): void {
  let parsed: URL;
  try {
    parsed = new URL(value);
  }
  catch {
    return invalid(path, "must be an absolute URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    invalid(path, "must use http or https");
  }
}

function parseTimestamp(value: unknown, path: string): { text: string; epochMs: number } {
  const text = nonEmptyString(value, path);
  const epochMs = Date.parse(text);
  if (!Number.isFinite(epochMs))
    invalid(path, "must be an ISO-8601 timestamp");
  return { text, epochMs };
}

function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  }
  catch (cause) {
    throw new IonicAriadaError("INVALID_ARIADA_JSON", "scan.json is not valid JSON", undefined, { cause });
  }
}

interface EnvelopeHeader {
  readonly url: string;
  readonly scanId: string;
  readonly started: { readonly text: string; readonly epochMs: number };
  readonly completed: { readonly text: string; readonly epochMs: number };
  readonly durationMs: number;
}

function parseEnvelopeHeader(envelope: Record<string, unknown>): EnvelopeHeader {
  if (envelope.$schema !== ARIADA_SCAN_SCHEMA) {
    invalid("scan.json.$schema", `must equal ${ARIADA_SCAN_SCHEMA}`);
  }
  const url = nonEmptyString(envelope.url, "scan.json.url");
  assertHttpUrl(url, "scan.json.url");
  const scanId = nonEmptyString(envelope.scanId, "scan.json.scanId");
  const started = parseTimestamp(envelope.startedAt, "scan.json.startedAt");
  const completed = parseTimestamp(envelope.completedAt, "scan.json.completedAt");
  const durationMs = nonNegativeInteger(envelope.durationMs, "scan.json.durationMs");
  if (completed.epochMs - started.epochMs !== durationMs) {
    invalid("scan.json.durationMs", "must equal completedAt minus startedAt");
  }
  return { url, scanId, started, completed, durationMs };
}

function assertReportIdentity(report: Record<string, unknown>, scanId: string, url: string): void {
  if (nonEmptyString(report.scanId, "report.scanId") !== scanId) {
    invalid("report.scanId", "must equal the envelope scanId");
  }
  if (nonEmptyString(report.url, "report.url") !== url) {
    invalid("report.url", "must equal the envelope URL");
  }
}

function parseSummary(envelope: Record<string, unknown>): AriadaScanEnvelope["summary"] {
  const summary = asRecord(envelope.summary, "scan.json.summary");
  assertOnlyKeys(summary, ["total", "byImpact"], "scan.json.summary");
  const total = nonNegativeInteger(summary.total, "summary.total");
  const byImpact = parseCounts(summary.byImpact);
  return { total, byImpact };
}

function assertSummaryMatchesFindings(total: number, byImpact: AriadaImpactCounts, findings: readonly AriadaFinding[]): void {
  const calculated: { critical: number; serious: number; moderate: number; minor: number } = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const finding of findings)
    calculated[finding.severity] += 1;
  if (total !== findings.length)
    invalid("summary.total", "must equal the number of findings");
  for (const severity of SEVERITIES) {
    if (byImpact[severity] !== calculated[severity]) {
      invalid(`summary.byImpact.${severity}`, "does not match the parsed findings");
    }
  }
}

function assertStatsTotal(report: Record<string, unknown>, total: number): void {
  if (report.stats !== undefined) {
    const stats = asRecord(report.stats, "report.stats");
    if (nonNegativeInteger(stats.totalViolations, "report.stats.totalViolations") !== total) {
      invalid("report.stats.totalViolations", "must equal summary.total");
    }
  }
}

function parseExitCode(envelope: Record<string, unknown>, findingsLength: number): AriadaScanEnvelope["exitCode"] {
  const exitCode = envelope.exitCode as AriadaScanEnvelope["exitCode"];
  if (exitCode !== 0 && exitCode !== 1)
    invalid("scan.json.exitCode", "must be 0 or 1");
  if (exitCode === 1 && findingsLength === 0) {
    invalid("scan.json.exitCode", "cannot be 1 when no findings exist");
  }
  return exitCode;
}

export function parseAriadaScanJson(text: string): AriadaScanEnvelope {
  const envelope = asRecord(parseJsonText(text), "scan.json");
  assertOnlyKeys(envelope, ["$schema", "url", "scanId", "startedAt", "completedAt", "durationMs", "summary", "report", "exitCode"], "scan.json");
  const header = parseEnvelopeHeader(envelope);
  const report = asRecord(envelope.report, "scan.json.report");
  assertReportIdentity(report, header.scanId, header.url);
  const findings = parseFindings(report.findings, header.scanId);
  const summary = parseSummary(envelope);
  assertSummaryMatchesFindings(summary.total, summary.byImpact, findings);
  assertStatsTotal(report, summary.total);
  const exitCode = parseExitCode(envelope, findings.length);
  return {
    $schema: ARIADA_SCAN_SCHEMA,
    url: header.url,
    scanId: header.scanId,
    startedAt: header.started.text,
    completedAt: header.completed.text,
    durationMs: header.durationMs,
    summary,
    report,
    findings,
    exitCode,
  };
}
