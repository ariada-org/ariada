// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { readFile } from "node:fs/promises";

const ARIADA_SCAN_SCHEMA = "https://ariada.org/schemas/cli-scan.v1.json";

export interface AriadaScanReport {
    $schema: typeof ARIADA_SCAN_SCHEMA;
    url: string;
    scanId?: string;
    startedAt?: string;
    completedAt?: string;
    durationMs: number;
    summary: {
        total: number;
        byImpact: Record<string, number>;
    };
    report: Record<string, unknown>;
    exitCode: 0 | 1;
}

export interface CliJsonError {
    level: string;
    code: string;
    message: string;
    details?: unknown;
}

export type ReadJson = (path: string) => Promise<unknown>;

export class ReportError extends Error {
    override readonly name = "ReportError";
}

export const readJsonFile: ReadJson = async (path) => {
    const text = await readFile(path, "utf8");
    return JSON.parse(text);
};

export function parseAriadaScanReport(value: unknown): AriadaScanReport {
    if (!isRecord(value))
        throw new ReportError("Ariada report must be a JSON object");
    if (value["$schema"] !== ARIADA_SCAN_SCHEMA) {
        throw new ReportError(`Ariada report has unsupported $schema: ${String(value["$schema"])}`);
    }
    if (typeof value["url"] !== "string")
        throw new ReportError("Ariada report.url must be a string");
    if (!isNonNegativeNumber(value["durationMs"])) {
        throw new ReportError("Ariada report.durationMs must be a non-negative number");
    }
    const summary = parseSummary(value["summary"]);
    if (!isRecord(value["report"]))
        throw new ReportError("Ariada report.report must be an object");
    if (value["exitCode"] !== 0 && value["exitCode"] !== 1) {
        throw new ReportError("Ariada report.exitCode must be 0 or 1");
    }
    return {
        $schema: ARIADA_SCAN_SCHEMA,
        url: value["url"],
        ...optionalStringFields(value),
        durationMs: value["durationMs"],
        summary,
        report: value["report"],
        exitCode: value["exitCode"],
    };
}

function parseSummary(value: unknown): AriadaScanReport["summary"] {
    if (!isRecord(value))
        throw new ReportError("Ariada report.summary must be an object");
    if (!Number.isInteger(value["total"]) || Number(value["total"]) < 0) {
        throw new ReportError("Ariada report.summary.total must be a non-negative integer");
    }
    return { total: Number(value["total"]), byImpact: parseByImpact(value["byImpact"]) };
}

function parseByImpact(value: unknown): Record<string, number> {
    if (!isRecord(value)) {
        throw new ReportError("Ariada report.summary.byImpact must be an object");
    }
    const byImpact: Record<string, number> = {};
    for (const [impact, count] of Object.entries(value)) {
        if (!Number.isInteger(count) || Number(count) < 0) {
            throw new ReportError(`Ariada impact count must be a non-negative integer: ${impact}`);
        }
        byImpact[impact] = Number(count);
    }
    return byImpact;
}

function optionalStringFields(value: Record<string, unknown>): Pick<AriadaScanReport, "scanId" | "startedAt" | "completedAt"> {
    return {
        ...(typeof value["scanId"] === "string" ? { scanId: value["scanId"] } : {}),
        ...(typeof value["startedAt"] === "string" ? { startedAt: value["startedAt"] } : {}),
        ...(typeof value["completedAt"] === "string" ? { completedAt: value["completedAt"] } : {}),
    };
}

export function parseCliJsonErrors(stderr: string): CliJsonError[] {
    const errors: CliJsonError[] = [];
    for (const line of stderr.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed === "")
            continue;
        try {
            const value = JSON.parse(trimmed);
            if (isRecord(value) &&
                typeof value["level"] === "string" &&
                typeof value["code"] === "string" &&
                typeof value["message"] === "string") {
                errors.push({
                    level: value["level"],
                    code: value["code"],
                    message: value["message"],
                    ...(value["details"] === undefined ? {} : { details: value["details"] }),
                });
            }
        }
        catch {
            // Ariada may also emit ordinary diagnostics; only JSON error lines are structured.
        }
    }
    return errors;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
