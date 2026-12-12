// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/parse.js` and `dist/parse.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { AriadaFinding, AriadaFindingStatus, AriadaGate, AriadaImpact, AriadaResult } from "./types.js";

export class AriadaResultParseError extends Error {
    readonly path: string;
    constructor(path: string, reason: string) {
        super("Invalid Ariada result at " + path + ": " + reason);
        this.name = "AriadaResultParseError";
        this.path = path;
    }
}
function asObject(value: unknown, path: string): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new AriadaResultParseError(path, "expected an object");
    }
    return value as Record<string, unknown>;
}
function readRequiredString(value: unknown, path: string): string {
    if (typeof value !== "string") {
        throw new AriadaResultParseError(path, "expected a string");
    }
    const normalized = value.trim();
    if (normalized.length === 0) {
        throw new AriadaResultParseError(path, "must not be empty");
    }
    return normalized;
}
function readOptionalString(value: unknown, path: string): string | undefined {
    return value === undefined ? undefined : readRequiredString(value, path);
}
function readAliasedString(object: Record<string, unknown>, primary: string, alias: string, path: string): string {
    const primaryValue = object[primary];
    const aliasValue = object[alias];
    if (primaryValue === undefined && aliasValue === undefined) {
        throw new AriadaResultParseError(path + "." + primary, "expected " + primary + " or " + alias);
    }
    const normalizedPrimary = primaryValue === undefined
        ? undefined
        : readRequiredString(primaryValue, path + "." + primary);
    const normalizedAlias = aliasValue === undefined
        ? undefined
        : readRequiredString(aliasValue, path + "." + alias);
    if (normalizedPrimary !== undefined &&
        normalizedAlias !== undefined &&
        normalizedPrimary !== normalizedAlias) {
        throw new AriadaResultParseError(path + "." + primary, primary + " conflicts with " + alias);
    }
    return (normalizedPrimary ?? normalizedAlias) as string;
}
function readUrl(value: unknown, path: string): string {
    const rawUrl = readRequiredString(value, path);
    let parsed;
    try {
        parsed = new URL(rawUrl);
    }
    catch {
        throw new AriadaResultParseError(path, "expected an absolute HTTP(S) URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new AriadaResultParseError(path, "expected an absolute HTTP(S) URL");
    }
    if (parsed.username.length > 0 || parsed.password.length > 0) {
        throw new AriadaResultParseError(path, "URL credentials are not allowed");
    }
    return parsed.href;
}
function readImpact(value: unknown, path: string): AriadaImpact {
    switch (value) {
        case "critical":
        case "serious":
        case "moderate":
        case "minor":
            return value;
        default:
            throw new AriadaResultParseError(path, "expected critical, serious, moderate, or minor");
    }
}
function readAliasedImpact(object: Record<string, unknown>, path: string): AriadaImpact {
    const severity = object["severity"];
    const impact = object["impact"];
    if (severity === undefined && impact === undefined) {
        throw new AriadaResultParseError(path + ".severity", "expected severity or impact");
    }
    const normalizedSeverity = severity === undefined
        ? undefined
        : readImpact(severity, path + ".severity");
    const normalizedImpact = impact === undefined ? undefined : readImpact(impact, path + ".impact");
    if (normalizedSeverity !== undefined &&
        normalizedImpact !== undefined &&
        normalizedSeverity !== normalizedImpact) {
        throw new AriadaResultParseError(path + ".severity", "severity conflicts with impact");
    }
    return (normalizedSeverity ?? normalizedImpact) as AriadaImpact;
}
function readStatus(value: unknown, path: string): AriadaFindingStatus {
    switch (value) {
        case "new":
        case "regressed":
        case "existing":
        case "unchanged":
        case "resolved":
            return value;
        default:
            throw new AriadaResultParseError(path, "expected new, regressed, existing, unchanged, or resolved");
    }
}
function compareStrings(left: string, right: string): number {
    if (left < right) {
        return -1;
    }
    return left > right ? 1 : 0;
}
function readWcag(value: unknown, path: string): string[] {
    if (!Array.isArray(value) || value.length === 0) {
        throw new AriadaResultParseError(path, "expected a non-empty array of WCAG success criteria");
    }
    const criteria = value.map((criterion, index) => {
        const normalized = readRequiredString(criterion, path + "[" + String(index) + "]");
        if (!/^[1-9][0-9]*\.[0-9]+\.[0-9]+$/.test(normalized)) {
            throw new AriadaResultParseError(path + "[" + String(index) + "]", "expected a WCAG success criterion such as 1.4.3");
        }
        return normalized;
    });
    return [...new Set(criteria)].sort(compareStrings);
}
function parseGate(value: unknown): AriadaGate {
    const gate = asObject(value, "$.gate");
    if (typeof gate["passed"] !== "boolean") {
        throw new AriadaResultParseError("$.gate.passed", "expected a boolean");
    }
    const reason = readOptionalString(gate["reason"], "$.gate.reason");
    return reason === undefined
        ? { passed: gate["passed"] }
        : { passed: gate["passed"], reason };
}
function parseFinding(value: unknown, path: string, inferredStatus: AriadaFindingStatus | undefined, fallbackPage: string | undefined): AriadaFinding {
    const finding = asObject(value, path);
    const ruleId = readAliasedString(finding, "ruleId", "id", path);
    const selector = readAliasedString(finding, "selector", "target", path);
    const page = finding["page"] === undefined
        ? fallbackPage
        : readUrl(finding["page"], path + ".page");
    if (page === undefined) {
        throw new AriadaResultParseError(path + ".page", "expected a finding page or top-level url");
    }
    const explicitStatus = finding["status"] === undefined
        ? undefined
        : readStatus(finding["status"], path + ".status");
    if (explicitStatus !== undefined &&
        inferredStatus !== undefined &&
        explicitStatus !== inferredStatus) {
        throw new AriadaResultParseError(path + ".status", "status conflicts with its top-level finding bucket");
    }
    const status = explicitStatus ?? inferredStatus ?? "unchanged";
    const ruleName = readOptionalString(finding["ruleName"], path + ".ruleName");
    const remediation = readOptionalString(finding["remediation"], path + ".remediation");
    const message = readOptionalString(finding["message"], path + ".message");
    return {
        ruleId,
        page,
        selector,
        impact: readAliasedImpact(finding, path),
        wcag: readWcag(finding["wcag"], path + ".wcag"),
        status,
        ...(ruleName === undefined ? {} : { ruleName }),
        ...(remediation === undefined ? {} : { remediation }),
        ...(message === undefined ? {} : { message }),
    };
}
export function parseAriadaResult(value: unknown): AriadaResult {
    const result = asObject(value, "$");
    const scanId = readOptionalString(result["scanId"], "$.scanId");
    const reportUrl = result["reportUrl"] === undefined
        ? undefined
        : readUrl(result["reportUrl"], "$.reportUrl");
    const fallbackPage = result["url"] === undefined ? undefined : readUrl(result["url"], "$.url");
    const findings: AriadaFinding[] = [];
    let hasFindingCollection = false;
    const collections: readonly (readonly [string, AriadaFindingStatus | undefined])[] = [
        ["findings", undefined],
        ["newFindings", "new"],
        ["regressedFindings", "regressed"],
    ];
    for (const [key, inferredStatus] of collections) {
        const collection = result[key];
        if (collection === undefined) {
            continue;
        }
        hasFindingCollection = true;
        if (!Array.isArray(collection)) {
            throw new AriadaResultParseError("$." + key, "expected an array");
        }
        collection.forEach((finding, index) => {
            findings.push(parseFinding(finding, "$." + key + "[" + String(index) + "]", inferredStatus, fallbackPage));
        });
    }
    if (!hasFindingCollection) {
        throw new AriadaResultParseError("$.findings", "expected findings, newFindings, or regressedFindings");
    }
    return {
        gate: parseGate(result["gate"]),
        findings,
        ...(scanId === undefined ? {} : { scanId }),
        ...(reportUrl === undefined ? {} : { reportUrl }),
    };
}
export function parseAriadaJson(json: string): AriadaResult {
    if (typeof json !== "string" || json.trim().length === 0) {
        throw new AriadaResultParseError("$", "expected non-empty JSON");
    }
    let decoded: unknown;
    try {
        decoded = JSON.parse(json);
    }
    catch {
        throw new AriadaResultParseError("$", "invalid JSON");
    }
    return parseAriadaResult(decoded);
}
