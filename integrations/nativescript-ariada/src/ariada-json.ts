// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada-json.js` and `dist/ariada-json.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { NativeScriptAriadaError } from "./errors.js";
import type { AriadaElementRef, AriadaFinding, AriadaImpactCounts, AriadaRegulatoryRef, AriadaReport, AriadaReportStats, AriadaScanEnvelope } from "./types.js";

const SCHEMA = "https://ariada.org/schemas/cli-scan.v1.json";
const SEVERITIES = ["critical", "serious", "moderate", "minor"] as const;
const FRAMEWORKS = ["WCAG", "EN 301 549", "ADA", "EAA", "GDPR", "Section 508"] as const;

function invalid(path: string, expectation: string): never {
  throw new NativeScriptAriadaError("ARIADA_JSON_INVALID", `Invalid Ariada JSON at ${path}: ${expectation}`, { details: { path, expectation } });
}

function exactObject(value: unknown, path: string, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return invalid(path, "expected an object");
  }
  const object = value as Record<string, unknown>;
  const allowed = new Set([...required, ...optional]);
  if (allowed.size > 0) {
    for (const key of Object.keys(object)) {
      if (!allowed.has(key))
        invalid(`${path}.${key}`, "unexpected property");
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(object, key))
      invalid(`${path}.${key}`, "missing required property");
  }
  return object;
}

function stringValue(value: unknown, path: string, nonEmpty: boolean = true): string {
  if (typeof value !== "string" || (nonEmpty && value.length === 0)) {
    return invalid(path, nonEmpty ? "expected a non-empty string" : "expected a string");
  }
  return value;
}

function numberValue(value: unknown, path: string, options: {
  readonly integer?: boolean;
  readonly min?: number;
  readonly max?: number;
} = {}): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return invalid(path, "expected a finite number");
  }
  if (options.integer && !Number.isInteger(value))
    invalid(path, "expected an integer");
  if (options.min !== undefined && value < options.min) {
    invalid(path, `expected a number >= ${options.min}`);
  }
  if (options.max !== undefined && value > options.max) {
    invalid(path, `expected a number <= ${options.max}`);
  }
  return value;
}

function arrayValue(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value))
    return invalid(path, "expected an array");
  return value;
}

function stringArray(value: unknown, path: string): string[] {
  return arrayValue(value, path).map((item, index) => stringValue(item, `${path}[${index}]`));
}

function optionalString(object: Record<string, unknown>, key: string, path: string): string | undefined {
  return object[key] === undefined ? undefined : stringValue(object[key], `${path}.${key}`, false);
}

function httpUrl(value: unknown, path: string): string {
  const raw = stringValue(value, path);
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return invalid(path, "expected an http(s) URL");
    }
  }
  catch {
    return invalid(path, "expected a parseable http(s) URL");
  }
  return raw;
}

function isoTimestamp(value: unknown, path: string): { raw: string; epoch: number } {
  const raw = stringValue(value, path);
  const epoch = Date.parse(raw);
  if (!Number.isFinite(epoch) || new Date(epoch).toISOString() !== raw) {
    return invalid(path, "expected a canonical ISO-8601 timestamp");
  }
  return { raw, epoch };
}

function enumValue<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    return invalid(path, `expected one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

function parseElement(value: unknown, path: string): AriadaElementRef {
  const object = exactObject(value, path, ["selector"], ["backendNodeId", "role", "name"]);
  const backendNodeId = object.backendNodeId === undefined
    ? undefined
    : numberValue(object.backendNodeId, `${path}.backendNodeId`, { integer: true, min: 0 });
  const role = optionalString(object, "role", path);
  const name = optionalString(object, "name", path);
  return {
    selector: stringValue(object.selector, `${path}.selector`),
    ...(backendNodeId === undefined ? {} : { backendNodeId }),
    ...(role === undefined ? {} : { role }),
    ...(name === undefined ? {} : { name }),
  };
}

function parseRegulatoryRef(value: unknown, path: string): AriadaRegulatoryRef {
  const object = exactObject(value, path, ["framework", "code"]);
  return {
    framework: enumValue(object.framework, FRAMEWORKS, `${path}.framework`),
    code: stringValue(object.code, `${path}.code`),
  };
}

function parseFinding(value: unknown, path: string, conflict: boolean = false): AriadaFinding {
  const required = ["id", "scanId", "domain", "ruleId", "severity", "element", "message"];
  const optional = [
    "criterion",
    "wcagMapping",
    "regulatoryMapping",
    "fingerprint",
    "confidence",
    ...(conflict ? ["conflictingDomains", "participants", "remediation"] : []),
  ];
  const object = exactObject(value, path, required, optional);
  if (conflict) {
    const domains = stringArray(object.conflictingDomains, `${path}.conflictingDomains`);
    if (domains.length === 0)
      invalid(`${path}.conflictingDomains`, "expected at least one domain");
    arrayValue(object.participants, `${path}.participants`).forEach((participant, index) => {
      parseElement(participant, `${path}.participants[${index}]`);
    });
    if (object.remediation !== undefined)
      stringValue(object.remediation, `${path}.remediation`, false);
  }
  const criterion = optionalString(object, "criterion", path);
  const wcagMapping = object.wcagMapping === undefined
    ? undefined
    : stringArray(object.wcagMapping, `${path}.wcagMapping`);
  const regulatoryMapping = object.regulatoryMapping === undefined
    ? undefined
    : arrayValue(object.regulatoryMapping, `${path}.regulatoryMapping`).map((item, index) => parseRegulatoryRef(item, `${path}.regulatoryMapping[${index}]`));
  const fingerprint = optionalString(object, "fingerprint", path);
  const confidence = object.confidence === undefined
    ? undefined
    : numberValue(object.confidence, `${path}.confidence`, { min: 0, max: 1 });
  return {
    id: stringValue(object.id, `${path}.id`),
    scanId: stringValue(object.scanId, `${path}.scanId`),
    domain: stringValue(object.domain, `${path}.domain`),
    ruleId: stringValue(object.ruleId, `${path}.ruleId`),
    severity: enumValue(object.severity, SEVERITIES, `${path}.severity`),
    element: parseElement(object.element, `${path}.element`),
    message: stringValue(object.message, `${path}.message`, false),
    ...(criterion === undefined ? {} : { criterion }),
    ...(wcagMapping === undefined ? {} : { wcagMapping }),
    ...(regulatoryMapping === undefined ? {} : { regulatoryMapping }),
    ...(fingerprint === undefined ? {} : { fingerprint }),
    ...(confidence === undefined ? {} : { confidence }),
  };
}

function validateSnapshot(value: unknown, path: string, scanId: string, url: string): Record<string, unknown> {
  const object = exactObject(value, path, ["scanId", "url", "timestamp", "axTree", "domOutline", "perfMetrics", "networkResources", "timings"], ["screenshot"]);
  if (stringValue(object.scanId, `${path}.scanId`) !== scanId) {
    invalid(`${path}.scanId`, "must equal the envelope scanId");
  }
  if (httpUrl(object.url, `${path}.url`) !== url)
    invalid(`${path}.url`, "must equal the envelope URL");
  numberValue(object.timestamp, `${path}.timestamp`, { integer: true, min: 0 });
  arrayValue(object.axTree, `${path}.axTree`).forEach((node, index) => {
    const nodePath = `${path}.axTree[${index}]`;
    const item = exactObject(node, nodePath, []);
    stringValue(item.nodeId, `${nodePath}.nodeId`);
  });
  arrayValue(object.domOutline, `${path}.domOutline`).forEach((entry, index) => {
    const entryPath = `${path}.domOutline[${index}]`;
    const item = exactObject(entry, entryPath, ["backendNodeId", "nodeName", "selector"], ["frameId"]);
    numberValue(item.backendNodeId, `${entryPath}.backendNodeId`, { integer: true, min: 0 });
    stringValue(item.nodeName, `${entryPath}.nodeName`);
    stringValue(item.selector, `${entryPath}.selector`);
    if (item.frameId !== undefined)
      stringValue(item.frameId, `${entryPath}.frameId`);
  });
  const metrics = exactObject(object.perfMetrics, `${path}.perfMetrics`, []);
  for (const [key, metric] of Object.entries(metrics))
    numberValue(metric, `${path}.perfMetrics.${key}`);
  arrayValue(object.networkResources, `${path}.networkResources`).forEach((resource, index) => {
    const resourcePath = `${path}.networkResources[${index}]`;
    const item = exactObject(resource, resourcePath, ["url"], ["status", "mimeType", "size"]);
    const resourceUrl = stringValue(item.url, `${resourcePath}.url`);
    try {
      new URL(resourceUrl);
    }
    catch {
      invalid(`${resourcePath}.url`, "expected a parseable absolute URL");
    }
    if (item.status !== undefined)
      numberValue(item.status, `${resourcePath}.status`, { integer: true, min: 0 });
    if (item.mimeType !== undefined)
      stringValue(item.mimeType, `${resourcePath}.mimeType`);
    if (item.size !== undefined)
      numberValue(item.size, `${resourcePath}.size`, { min: 0 });
  });
  if (object.screenshot !== undefined) {
    const bytes = Array.isArray(object.screenshot)
      ? object.screenshot
      : Object.values(exactObject(object.screenshot, `${path}.screenshot`, []));
    bytes.forEach((byte, index) => {
      numberValue(byte, `${path}.screenshot[${index}]`, { integer: true, min: 0, max: 255 });
    });
  }
  const timings = exactObject(object.timings, `${path}.timings`, ["navigationMs", "axTreeMs", "domMs", "totalMs"]);
  for (const key of ["navigationMs", "axTreeMs", "domMs", "totalMs"]) {
    numberValue(timings[key], `${path}.timings.${key}`, { min: 0 });
  }
  return object;
}

function parseFindings(value: unknown, path: string): AriadaReport["findings"] {
  if (Array.isArray(value)) {
    return value.map((finding, index) => parseFinding(finding, `${path}[${index}]`));
  }
  const object = exactObject(value, path, []);
  const parsed: Record<string, AriadaFinding[]> = {};
  for (const [domain, findings] of Object.entries(object)) {
    if (domain.length === 0)
      invalid(path, "finding group names must not be empty");
    parsed[domain] = arrayValue(findings, `${path}.${domain}`).map((finding, index) => {
      const parsedFinding = parseFinding(finding, `${path}.${domain}[${index}]`);
      if (parsedFinding.domain !== domain) {
        invalid(`${path}.${domain}[${index}].domain`, `must equal its finding group '${domain}'`);
      }
      return parsedFinding;
    });
  }
  return parsed;
}

export function flattenAriadaFindings(report: AriadaReport): readonly AriadaFinding[] {
  return Array.isArray(report.findings)
    ? report.findings
    : Object.values(report.findings).flat();
}

function parseStats(value: unknown, path: string): AriadaReportStats {
  const object = exactObject(value, path, ["totalViolations", "durationMs", "analyzersRun", "elementsScanned"]);
  return {
    totalViolations: numberValue(object.totalViolations, `${path}.totalViolations`, { integer: true, min: 0 }),
    durationMs: numberValue(object.durationMs, `${path}.durationMs`, { min: 0 }),
    analyzersRun: stringArray(object.analyzersRun, `${path}.analyzersRun`),
    elementsScanned: numberValue(object.elementsScanned, `${path}.elementsScanned`, { integer: true, min: 0 }),
  };
}

function parseReport(value: unknown, path: string, scanId: string, url: string): AriadaReport {
  const object = exactObject(value, path, ["scanId", "url", "timestamp", "snapshot", "findings", "conflicts", "stats"]);
  if (stringValue(object.scanId, `${path}.scanId`) !== scanId) {
    invalid(`${path}.scanId`, "must equal the envelope scanId");
  }
  if (httpUrl(object.url, `${path}.url`) !== url)
    invalid(`${path}.url`, "must equal the envelope URL");
  const findings = parseFindings(object.findings, `${path}.findings`);
  return {
    scanId,
    url,
    timestamp: numberValue(object.timestamp, `${path}.timestamp`, { integer: true, min: 0 }),
    snapshot: validateSnapshot(object.snapshot, `${path}.snapshot`, scanId, url),
    findings,
    conflicts: arrayValue(object.conflicts, `${path}.conflicts`).map((finding, index) => parseFinding(finding, `${path}.conflicts[${index}]`, true)),
    stats: parseStats(object.stats, `${path}.stats`),
  };
}

function parseCounts(value: unknown, path: string): AriadaImpactCounts {
  const object = exactObject(value, path, SEVERITIES);
  return {
    critical: numberValue(object.critical, `${path}.critical`, { integer: true, min: 0 }),
    serious: numberValue(object.serious, `${path}.serious`, { integer: true, min: 0 }),
    moderate: numberValue(object.moderate, `${path}.moderate`, { integer: true, min: 0 }),
    minor: numberValue(object.minor, `${path}.minor`, { integer: true, min: 0 }),
  };
}

function counted(findings: readonly AriadaFinding[]): AriadaImpactCounts {
  const counts: {
    critical: number;
    serious: number;
    moderate: number;
    minor: number;
  } = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const finding of findings)
    counts[finding.severity] += 1;
  return counts;
}

export function parseAriadaScanJson(json: string): AriadaScanEnvelope {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  }
  catch (cause) {
    throw new NativeScriptAriadaError("ARIADA_JSON_INVALID", "Ariada scan artifact is not valid JSON", { cause });
  }
  const object = exactObject(raw, "$", [
    "$schema",
    "url",
    "scanId",
    "startedAt",
    "completedAt",
    "durationMs",
    "summary",
    "report",
    "exitCode",
  ]);
  if (object.$schema !== SCHEMA)
    invalid("$.$schema", `expected exactly ${SCHEMA}`);
  const url = httpUrl(object.url, "$.url");
  const scanId = stringValue(object.scanId, "$.scanId");
  const startedAt = isoTimestamp(object.startedAt, "$.startedAt");
  const completedAt = isoTimestamp(object.completedAt, "$.completedAt");
  const durationMs = numberValue(object.durationMs, "$.durationMs", { integer: true, min: 0 });
  if (completedAt.epoch < startedAt.epoch || completedAt.epoch - startedAt.epoch !== durationMs) {
    invalid("$.completedAt", "must be startedAt + durationMs");
  }
  const summaryObject = exactObject(object.summary, "$.summary", ["total", "byImpact"]);
  const total = numberValue(summaryObject.total, "$.summary.total", { integer: true, min: 0 });
  const byImpact = parseCounts(summaryObject.byImpact, "$.summary.byImpact");
  const report = parseReport(object.report, "$.report", scanId, url);
  const findings = flattenAriadaFindings(report);
  const actualCounts = counted(findings);
  if (total !== findings.length)
    invalid("$.summary.total", "must equal the number of report findings");
  for (const severity of SEVERITIES) {
    if (byImpact[severity] !== actualCounts[severity]) {
      invalid(`$.summary.byImpact.${severity}`, "must equal the number of findings at that severity");
    }
  }
  if (report.stats.totalViolations !== findings.length) {
    invalid("$.report.stats.totalViolations", "must equal the number of report findings");
  }
  const exitCode = numberValue(object.exitCode, "$.exitCode", { integer: true, min: 0, max: 1 });
  return {
    $schema: SCHEMA,
    url,
    scanId,
    startedAt: startedAt.raw,
    completedAt: completedAt.raw,
    durationMs,
    summary: { total, byImpact },
    report,
    exitCode: exitCode as 0 | 1,
  };
}
