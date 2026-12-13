// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/parse.js` and `dist/parse.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { AriadaInputError } from "./errors.js";
import type { AriadaGateResult, AriadaGateStatus, AriadaImpact, AriadaViolation } from "./types.js";

type ParsedRoot = {
    readonly schemaVersion?: unknown;
    readonly target?: unknown;
    readonly gate?: unknown;
    readonly violations?: unknown;
    readonly generatedAt?: unknown;
};
type ParsedTarget = {
    readonly url?: unknown;
};
type ParsedGate = {
    readonly id?: unknown;
    readonly name?: unknown;
    readonly status?: unknown;
};
type ParsedViolation = {
    readonly id?: unknown;
    readonly impact?: unknown;
    readonly message?: unknown;
    readonly count?: unknown;
    readonly helpUrl?: unknown;
};

const MAX_URL_LENGTH = 2_048;
const MAX_VIOLATIONS = 1_000;
const IMPACTS = new Set<string>([
    "critical",
    "serious",
    "moderate",
    "minor",
]);
const STATUSES = new Set<string>(["failed", "passed"]);
function fail(path: string, message: string): never {
    throw new AriadaInputError(`${path}: ${message}`);
}
function containsControlCharacters(value: string): boolean {
    for (const character of value) {
        const codePoint = character.codePointAt(0);
        if (codePoint !== undefined && (codePoint <= 31 || codePoint === 127))
            return true;
    }
    return false;
}
function asRecord(value: unknown, path: string): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        fail(path, "expected an object");
    }
    return value as Record<string, unknown>;
}
function assertExactKeys(value: Record<string, unknown>, allowedKeys: readonly string[], path: string): void {
    const allowed = new Set(allowedKeys);
    for (const key of Object.keys(value)) {
        if (!allowed.has(key)) {
            fail(path, `unknown field ${JSON.stringify(key)}`);
        }
    }
}
function readString(value: Record<string, unknown>, key: string, path: string, maxLength: number): string {
    const candidate = value[key];
    if (typeof candidate !== "string") {
        fail(`${path}.${key}`, "expected a string");
    }
    const normalized = candidate.trim();
    if (normalized.length === 0) {
        fail(`${path}.${key}`, "must not be empty");
    }
    if (normalized.length > maxLength) {
        fail(`${path}.${key}`, `must not exceed ${maxLength} characters`);
    }
    if (containsControlCharacters(normalized)) {
        fail(`${path}.${key}`, "must not contain control characters");
    }
    return normalized;
}
function compareText(left: string, right: string): number {
    if (left < right)
        return -1;
    if (left > right)
        return 1;
    return 0;
}
export function normalizeTargetUrl(input: string): string {
    const value = input.trim();
    if (value.length === 0 || value.length > MAX_URL_LENGTH) {
        fail("$.target.url", `must contain 1-${MAX_URL_LENGTH} characters`);
    }
    let url: URL;
    try {
        url = new URL(value);
    }
    catch {
        fail("$.target.url", "must be an absolute URL");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
        fail("$.target.url", "must use http or https");
    }
    if (url.username !== "" || url.password !== "") {
        fail("$.target.url", "must not contain credentials");
    }
    url.hash = "";
    if (url.pathname.length > 1) {
        url.pathname = url.pathname.replace(/\/+$/u, "");
    }
    const query = [...url.searchParams.entries()].sort(([leftKey, leftValue], [rightKey, rightValue]) => {
        const keyOrder = compareText(leftKey, rightKey);
        return keyOrder === 0 ? compareText(leftValue, rightValue) : keyOrder;
    });
    url.search = "";
    for (const [key, valuePart] of query) {
        url.searchParams.append(key, valuePart);
    }
    return url.toString();
}
export function normalizeGateIdentity(gateId: string): string {
    return gateId.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}
function parseViolation(value: unknown, index: number): AriadaViolation {
    const path = `$.violations[${index}]`;
    const record = asRecord(value, path) as ParsedViolation;
    assertExactKeys(record, ["id", "impact", "message", "count", "helpUrl"], path);
    const id = readString(record, "id", path, 128);
    const impactValue = readString(record, "impact", path, 16);
    if (!IMPACTS.has(impactValue)) {
        fail(`${path}.impact`, "must be critical, serious, moderate, or minor");
    }
    const impact = impactValue as AriadaImpact;
    const message = readString(record, "message", path, 2_000);
    const countValue = record.count as number | undefined;
    let count = 1;
    if (countValue !== undefined) {
        if (!Number.isSafeInteger(countValue) || countValue < 1 || countValue > 1_000_000) {
            fail(`${path}.count`, "must be an integer from 1 to 1000000");
        }
        count = countValue;
    }
    const helpUrlValue = record.helpUrl;
    if (helpUrlValue === undefined) {
        return { id, impact, message, count };
    }
    if (typeof helpUrlValue !== "string") {
        fail(`${path}.helpUrl`, "expected a string");
    }
    const helpUrl = normalizeTargetUrl(helpUrlValue);
    return { id, impact, message, count, helpUrl };
}
function parseGeneratedAt(value: unknown): string | undefined {
    if (value === undefined)
        return undefined;
    if (typeof value !== "string" || !value.includes("T")) {
        fail("$.generatedAt", "must be an ISO 8601 timestamp");
    }
    const timestamp = Date.parse(value);
    if (!Number.isFinite(timestamp)) {
        fail("$.generatedAt", "must be an ISO 8601 timestamp");
    }
    return new Date(timestamp).toISOString();
}
export function parseAriadaResult(input: unknown): AriadaGateResult {
    let decoded = input;
    if (typeof input === "string") {
        try {
            decoded = JSON.parse(input);
        }
        catch {
            fail("$", "invalid JSON");
        }
    }
    const root = asRecord(decoded, "$") as ParsedRoot;
    assertExactKeys(root, ["schemaVersion", "target", "gate", "violations", "generatedAt"], "$");
    if (root.schemaVersion !== "1") {
        fail("$.schemaVersion", 'must equal "1"');
    }
    const target = asRecord(root.target, "$.target") as ParsedTarget;
    assertExactKeys(target, ["url"], "$.target");
    const targetUrl = normalizeTargetUrl(readString(target, "url", "$.target", MAX_URL_LENGTH));
    const gate = asRecord(root.gate, "$.gate") as ParsedGate;
    assertExactKeys(gate, ["id", "name", "status"], "$.gate");
    const gateId = readString(gate, "id", "$.gate", 128);
    const gateName = readString(gate, "name", "$.gate", 256);
    const statusValue = readString(gate, "status", "$.gate", 16);
    if (!STATUSES.has(statusValue)) {
        fail("$.gate.status", "must be failed or passed");
    }
    const status = statusValue as AriadaGateStatus;
    if (!Array.isArray(root.violations)) {
        // eslint-disable-next-line sonarjs/no-duplicate-string -- locate path kept from dist; extracting a constant would break token identity
        fail("$.violations", "expected an array");
    }
    if (root.violations.length > MAX_VIOLATIONS) {
        fail("$.violations", `must not contain more than ${MAX_VIOLATIONS} entries`);
    }
    const violations = root.violations.map(parseViolation);
    const duplicateIds = new Set<string>();
    for (const violation of violations) {
        const identity = normalizeGateIdentity(violation.id);
        if (duplicateIds.has(identity)) {
            fail("$.violations", `duplicate violation id ${JSON.stringify(violation.id)}`);
        }
        duplicateIds.add(identity);
    }
    if (status === "failed" && violations.length === 0) {
        fail("$.violations", "a failed gate must contain at least one violation");
    }
    if (status === "passed" && violations.length !== 0) {
        fail("$.violations", "a passed gate must not contain violations");
    }
    const generatedAt = parseGeneratedAt(root.generatedAt);
    const result: AriadaGateResult = {
        schemaVersion: "1",
        target: { url: targetUrl },
        gate: { id: gateId, name: gateName, status },
        violations,
    };
    return generatedAt === undefined ? result : { ...result, generatedAt };
}
