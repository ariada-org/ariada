// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { WrapperError } from "./errors.js";

export const IMPACTS = ["critical", "serious", "moderate", "minor"] as const;

export type Impact = (typeof IMPACTS)[number];

export type ImpactCounts = Readonly<Record<Impact, number>>;

export interface AriadaScanEnvelope {
    readonly $schema: string;
    readonly url: string;
    readonly scanId?: string;
    readonly startedAt: string;
    readonly completedAt: string;
    readonly durationMs: number;
    readonly summary: {
        readonly total: number;
        readonly byImpact: ImpactCounts;
    };
    readonly report: Readonly<Record<string, unknown>>;
    readonly exitCode: 0 | 1;
}

interface ScanRecord {
    readonly [key: string]: unknown;
    readonly summary?: unknown;
    readonly byImpact?: unknown;
    readonly report?: unknown;
    readonly exitCode?: unknown;
    readonly scanId?: unknown;
}

function asRecord(value: unknown, field: string): ScanRecord {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new WrapperError("E_REPORT_INVALID", `${field} must be an object`);
    }
    return value as ScanRecord;
}

function readString(record: ScanRecord, field: string): string {
    const value = record[field];
    if (typeof value !== "string" || value.length === 0) {
        throw new WrapperError("E_REPORT_INVALID", `${field} must be a non-empty string`);
    }
    return value;
}

function readNonNegativeInteger(record: ScanRecord, field: string): number {
    const value = record[field] as number;
    if (!Number.isInteger(value) || value < 0) {
        throw new WrapperError("E_REPORT_INVALID", `${field} must be a non-negative integer`);
    }
    return value;
}

export function parseAriadaScanJson(json: string): AriadaScanEnvelope {
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    }
    catch (error) {
        throw new WrapperError("E_REPORT_INVALID", "Ariada scan output is not valid JSON", {}, { cause: error });
    }
    const envelope = asRecord(parsed, "scan envelope");
    const summary = asRecord(envelope.summary, "summary");
    const byImpactRecord = asRecord(summary.byImpact, "summary.byImpact");
    const report = asRecord(envelope.report, "report");
    const exitCode = envelope.exitCode;
    if (exitCode !== 0 && exitCode !== 1) {
        throw new WrapperError("E_REPORT_INVALID", "exitCode must be Ariada scan outcome 0 or 1", { exitCode });
    }
    const scanId = envelope.scanId;
    if (scanId !== undefined && (typeof scanId !== "string" || scanId.length === 0)) {
        throw new WrapperError("E_REPORT_INVALID", "scanId must be a non-empty string when present");
    }
    const byImpact = {
        critical: readNonNegativeInteger(byImpactRecord, "critical"),
        serious: readNonNegativeInteger(byImpactRecord, "serious"),
        moderate: readNonNegativeInteger(byImpactRecord, "moderate"),
        minor: readNonNegativeInteger(byImpactRecord, "minor"),
    };
    return {
        $schema: readString(envelope, "$schema"),
        url: readString(envelope, "url"),
        ...(scanId === undefined ? {} : { scanId }),
        startedAt: readString(envelope, "startedAt"),
        completedAt: readString(envelope, "completedAt"),
        durationMs: readNonNegativeInteger(envelope, "durationMs"),
        summary: {
            total: readNonNegativeInteger(summary, "total"),
            byImpact,
        },
        report,
        exitCode,
    };
}
