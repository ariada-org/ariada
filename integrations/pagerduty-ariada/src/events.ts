// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/events.js` and `dist/events.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { createHash } from "node:crypto";

import { AriadaInputError, PagerDutyConfigError } from "./errors.js";
import { normalizeGateIdentity, parseAriadaResult } from "./parse.js";
import type { AriadaGateResult, AriadaImpact, AriadaViolation, PagerDutyOptions, PagerDutyResolveEvent, PagerDutySeverity, PagerDutyTopViolation, PagerDutyTriggerEvent, ResolveIncidentOptions } from "./types.js";

export const PAGERDUTY_EVENTS_V2_URL = "https://events.pagerduty.com/v2/enqueue";
const IMPACT_RANK: Record<AriadaImpact, number> = {
    critical: 4,
    serious: 3,
    moderate: 2,
    minor: 1,
};
const ROUTING_KEY_PATTERN = /^[A-Za-z0-9]{32}$/u;

interface NormalizedOptions {
    readonly routingKey: string;
    readonly endpoint: string;
    readonly source?: string;
    readonly component?: string;
    readonly group: string;
    readonly eventClass: string;
    readonly maxTopViolations: number;
}
function validateOptionalText(value: string | undefined, name: string, maxLength: number): string | undefined {
    if (value === undefined)
        return undefined;
    const normalized = value.trim();
    if (normalized.length === 0 || normalized.length > maxLength) {
        throw new PagerDutyConfigError(`${name} must contain 1-${maxLength} characters`);
    }
    return normalized;
}
function validateDedupKey(value: string): string {
    const normalized = value.trim();
    if (normalized.length === 0 || normalized.length > 255) {
        throw new PagerDutyConfigError("dedupKey must contain 1-255 characters");
    }
    return normalized;
}
function normalizeOptions(options: PagerDutyOptions): NormalizedOptions {
    if (!ROUTING_KEY_PATTERN.test(options.routingKey)) {
        throw new PagerDutyConfigError("routingKey must be a 32-character alphanumeric Events API v2 integration key");
    }
    const endpointValue = options.endpoint ?? PAGERDUTY_EVENTS_V2_URL;
    let endpoint: URL;
    try {
        endpoint = new URL(endpointValue);
    }
    catch {
        throw new PagerDutyConfigError("endpoint must be an absolute HTTPS URL");
    }
    if (endpoint.protocol !== "https:" || endpoint.username !== "" || endpoint.password !== "" || endpoint.hash !== "") {
        throw new PagerDutyConfigError("endpoint must be an HTTPS URL without credentials or a fragment");
    }
    const maxTopViolations = options.maxTopViolations ?? 5;
    if (!Number.isInteger(maxTopViolations) || maxTopViolations < 1 || maxTopViolations > 20) {
        throw new PagerDutyConfigError("maxTopViolations must be an integer from 1 to 20");
    }
    const source = validateOptionalText(options.source, "source", 253);
    const component = validateOptionalText(options.component, "component", 255);
    const group = validateOptionalText(options.group, "group", 255) ?? "ariada";
    const eventClass = validateOptionalText(options.eventClass, "eventClass", 255) ?? "quality-gate";
    return {
        routingKey: options.routingKey,
        endpoint: endpoint.toString(),
        ...(source === undefined ? {} : { source }),
        ...(component === undefined ? {} : { component }),
        group,
        eventClass,
        maxTopViolations,
    };
}
function compareText(left: string, right: string): number {
    if (left < right)
        return -1;
    if (left > right)
        return 1;
    return 0;
}
export function getWorstImpact(violations: readonly AriadaViolation[]): AriadaImpact {
    const first = violations[0];
    if (first === undefined) {
        throw new AriadaInputError("cannot calculate severity without violations");
    }
    return violations.reduce((worst, violation) => IMPACT_RANK[violation.impact] > IMPACT_RANK[worst] ? violation.impact : worst, first.impact);
}
export function mapImpactToSeverity(impact: AriadaImpact): PagerDutySeverity {
    switch (impact) {
        case "critical":
            return "critical";
        case "serious":
            return "error";
        case "moderate":
            return "warning";
        case "minor":
            return "info";
    }
}
export function createDedupKey(input: unknown): string {
    const result = parseAriadaResult(input);
    const identity = `${result.target.url}\u0000${normalizeGateIdentity(result.gate.id)}`;
    return `ariada:${createHash("sha256").update(identity, "utf8").digest("hex")}`;
}
function truncateSummary(value: string): string {
    return value.length <= 1_024 ? value : `${value.slice(0, 1_021)}...`;
}
function topViolations(violations: readonly AriadaViolation[], limit: number): PagerDutyTopViolation[] {
    return [...violations]
        .sort((left, right) => {
        const impactOrder = IMPACT_RANK[right.impact] - IMPACT_RANK[left.impact];
        return impactOrder === 0 ? compareText(left.id, right.id) : impactOrder;
    })
        .slice(0, limit)
        .map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        message: violation.message,
        count: violation.count,
        ...(violation.helpUrl === undefined ? {} : { help_url: violation.helpUrl }),
    }));
}
function assertFailed(result: AriadaGateResult): void {
    if (result.gate.status !== "failed") {
        throw new AriadaInputError("triggerIncident requires a failed Ariada gate result");
    }
}
function assertPassed(result: AriadaGateResult): void {
    if (result.gate.status !== "passed") {
        throw new AriadaInputError("resolveIncident requires a passed Ariada gate result");
    }
}
export function buildTriggerEvent(input: unknown, options: PagerDutyOptions): PagerDutyTriggerEvent {
    const result = parseAriadaResult(input);
    assertFailed(result);
    const config = normalizeOptions(options);
    const worstImpact = getWorstImpact(result.violations);
    const violationCount = result.violations.reduce((total, violation) => total + violation.count, 0);
    const summary = truncateSummary(`Ariada gate "${result.gate.name}" failed for ${result.target.url}: ${violationCount} violation${violationCount === 1 ? "" : "s"}; worst impact ${worstImpact}`);
    const customDetails: PagerDutyTriggerEvent["payload"]["custom_details"] = {
        target_url: result.target.url,
        gate_id: result.gate.id,
        gate_name: result.gate.name,
        gate_status: "failed",
        violation_count: violationCount,
        worst_impact: worstImpact,
        top_violations: topViolations(result.violations, config.maxTopViolations),
        ...(result.generatedAt === undefined ? {} : { generated_at: result.generatedAt }),
    };
    const payload: PagerDutyTriggerEvent["payload"] = {
        summary,
        source: config.source ?? new URL(result.target.url).hostname,
        severity: mapImpactToSeverity(worstImpact),
        ...(result.generatedAt === undefined ? {} : { timestamp: result.generatedAt }),
        component: config.component ?? result.gate.id,
        group: config.group,
        class: config.eventClass,
        custom_details: customDetails,
    };
    return {
        routing_key: config.routingKey,
        event_action: "trigger",
        dedup_key: createDedupKey(result),
        payload,
        links: [{ href: result.target.url, text: "Open checked URL" }],
    };
}
export function buildResolveEvent(input: unknown, options: ResolveIncidentOptions): PagerDutyResolveEvent {
    const result = parseAriadaResult(input);
    assertPassed(result);
    const config = normalizeOptions(options);
    const dedupKey = options.dedupKey === undefined
        ? createDedupKey(result)
        : validateDedupKey(options.dedupKey);
    return {
        routing_key: config.routingKey,
        event_action: "resolve",
        dedup_key: dedupKey,
    };
}
export function pagerDutyEndpoint(options: PagerDutyOptions): string {
    return normalizeOptions(options).endpoint;
}
export function assertValidDedupKey(value: string): string {
    return validateDedupKey(value);
}
