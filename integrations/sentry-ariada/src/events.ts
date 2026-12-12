// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/events.js` and `dist/events.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { parseAriadaResult } from "./parse.js";
import type { AriadaFinding, AriadaImpact, SentryEvent, SentryEventOptions, SentryLevel } from "./types.js";

export class SentryConfigurationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SentryConfigurationError";
    }
}
export function mapImpactToSentryLevel(impact: AriadaImpact): SentryLevel {
    switch (impact) {
        case "critical":
            return "fatal";
        case "serious":
            return "error";
        case "moderate":
            return "warning";
        case "minor":
            return "info";
    }
}
function compareStrings(left: string, right: string): number {
    if (left < right) {
        return -1;
    }
    return left > right ? 1 : 0;
}
function isActionable(finding: AriadaFinding): boolean {
    return finding.status === "new" || finding.status === "regressed";
}
function findingIdentity(finding: AriadaFinding): string {
    return [finding.ruleId, finding.selector, finding.page].join("\u0000");
}
function findingSortKey(finding: AriadaFinding): string {
    return [
        finding.ruleId,
        finding.selector,
        finding.page,
        finding.status === "regressed" ? "0" : "1",
        finding.impact,
        finding.wcag.join(","),
        finding.ruleName ?? "",
        finding.remediation ?? "",
        finding.message ?? "",
    ].join("\u0000");
}
function deduplicateFindings(findings: readonly AriadaFinding[]): AriadaFinding[] {
    const sorted = findings
        .filter(isActionable)
        .sort((left, right) => compareStrings(findingSortKey(left), findingSortKey(right)));
    const unique = new Map<string, AriadaFinding>();
    for (const finding of sorted) {
        const identity = findingIdentity(finding);
        if (!unique.has(identity)) {
            unique.set(identity, finding);
        }
    }
    return [...unique.values()].sort((left, right) => compareStrings(findingSortKey(left), findingSortKey(right)));
}
function readMetadata(value: string | undefined, name: string): string | undefined {
    if (value === undefined) {
        return undefined;
    }
    const normalized = value.trim();
    if (normalized.length === 0) {
        throw new SentryConfigurationError(name + " must not be empty");
    }
    return normalized;
}
function addEventMetadata(event: SentryEvent, options: SentryEventOptions): SentryEvent {
    const environment = readMetadata(options.environment, "environment");
    const release = readMetadata(options.release, "release");
    return {
        ...event,
        ...(environment === undefined ? {} : { environment }),
        ...(release === undefined ? {} : { release }),
    };
}
function findingEvent(finding: AriadaFinding, options: SentryEventOptions): SentryEvent {
    const project = readMetadata(options.project, "project");
    const label = finding.ruleName ?? finding.ruleId;
    const extra: Record<string, unknown> = {
        selector: finding.selector,
        status: finding.status,
        ruleId: finding.ruleId,
        page: finding.page,
    };
    if (finding.remediation !== undefined) {
        extra["remediation"] = finding.remediation;
    }
    if (finding.message !== undefined) {
        extra["message"] = finding.message;
    }
    return addEventMetadata({
        message: "Ariada " +
            finding.status +
            " accessibility violation: " +
            label,
        level: mapImpactToSentryLevel(finding.impact),
        logger: "ariada",
        platform: "node",
        fingerprint: [finding.ruleId, finding.selector],
        tags: {
            event_kind: "violation",
            ariada_status: finding.status,
            rule_id: finding.ruleId,
            url: finding.page,
            impact: finding.impact,
            wcag_sc: finding.wcag.join(","),
            ...(project === undefined ? {} : { sentry_project: project }),
        },
        extra,
    }, options);
}
function gateEvent(findings: readonly AriadaFinding[], gateReason: string | undefined, scanId: string | undefined, reportUrl: string | undefined, options: SentryEventOptions): SentryEvent {
    const firstFinding = findings[0];
    if (firstFinding === undefined) {
        throw new SentryConfigurationError("Cannot build a gate event without actionable findings");
    }
    const project = readMetadata(options.project, "project");
    const newCount = findings.filter((finding) => finding.status === "new").length;
    const regressedCount = findings.length - newCount;
    const wcag = [
        ...new Set(findings.flatMap((finding) => finding.wcag)),
    ].sort(compareStrings);
    const extra: Record<string, unknown> = {
        newFindings: newCount,
        regressedFindings: regressedCount,
        totalActionableFindings: findings.length,
    };
    if (gateReason !== undefined) {
        extra["reason"] = gateReason;
    }
    if (scanId !== undefined) {
        extra["scanId"] = scanId;
    }
    if (reportUrl !== undefined) {
        extra["reportUrl"] = reportUrl;
    }
    return addEventMetadata({
        message: "Ariada accessibility gate failed for " + firstFinding.page,
        level: "error",
        logger: "ariada",
        platform: "node",
        fingerprint: ["ariada-gate-fail", firstFinding.page],
        tags: {
            event_kind: "gate-fail",
            ariada_status: "gate-failed",
            url: firstFinding.page,
            impact: "gate-failure",
            wcag_sc: wcag.join(","),
            ...(project === undefined ? {} : { sentry_project: project }),
        },
        extra,
    }, options);
}
export function buildSentryEvents(input: unknown, options: SentryEventOptions = {}): readonly SentryEvent[] {
    const result = parseAriadaResult(input);
    const findings = deduplicateFindings(result.findings);
    if (findings.length === 0) {
        return [];
    }
    const events = findings.map((finding) => findingEvent(finding, options));
    if (!result.gate.passed) {
        events.push(gateEvent(findings, result.gate.reason, result.scanId, result.reportUrl, options));
    }
    return events;
}
