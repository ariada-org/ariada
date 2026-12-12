// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada-json.js` and `dist/ariada-json.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { AriadaExecutionError } from './errors.js';
import type { AriadaCliErrorPayload, AriadaImpactCounts, AriadaScanEnvelope } from './internal-types.js';

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(record: Record<string, unknown>, key: string): string {
    const value = record[key];
    if (typeof value !== 'string' || value.length === 0) {
        throw new AriadaExecutionError('E_INVALID_JSON', `Ariada JSON field ${key} must be a string`, 3);
    }
    return value;
}

function requireNumber(record: Record<string, unknown>, key: string): number {
    const value = record[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw new AriadaExecutionError('E_INVALID_JSON', `Ariada JSON field ${key} must be a non-negative number`, 3);
    }
    return value;
}

function parseImpactCounts(value: unknown): AriadaImpactCounts {
    if (!isRecord(value)) {
        throw new AriadaExecutionError('E_INVALID_JSON', 'Ariada summary.byImpact must be an object', 3);
    }
    return {
        minor: requireNumber(value, 'minor'),
        moderate: requireNumber(value, 'moderate'),
        serious: requireNumber(value, 'serious'),
        critical: requireNumber(value, 'critical'),
    };
}

export function parseAriadaScanJson(input: string): AriadaScanEnvelope {
    let value;
    try {
        value = JSON.parse(input);
    }
    catch (error) {
        throw new AriadaExecutionError('E_INVALID_JSON', 'Ariada did not produce valid scan JSON', 3, undefined, { cause: error });
    }
    if (!isRecord(value)) {
        throw new AriadaExecutionError('E_INVALID_JSON', 'Ariada scan JSON must be an object', 3);
    }
    const summary = value['summary'];
    const report = value['report'];
    const exitCode = value['exitCode'];
    if (!isRecord(summary) || !isRecord(report)) {
        throw new AriadaExecutionError('E_INVALID_JSON', 'Ariada scan JSON must contain summary and report objects', 3);
    }
    if (exitCode !== 0 && exitCode !== 1) {
        throw new AriadaExecutionError('E_INVALID_JSON', 'Ariada scan JSON exitCode must be 0 or 1', 3);
    }
    const scanId = value['scanId'];
    if (scanId !== undefined && typeof scanId !== 'string') {
        throw new AriadaExecutionError('E_INVALID_JSON', 'Ariada scanId must be a string', 3);
    }
    return {
        $schema: requireString(value, '$schema'),
        url: requireString(value, 'url'),
        scanId,
        startedAt: requireString(value, 'startedAt'),
        completedAt: requireString(value, 'completedAt'),
        durationMs: requireNumber(value, 'durationMs'),
        summary: {
            total: requireNumber(summary, 'total'),
            byImpact: parseImpactCounts(summary['byImpact']),
        },
        report,
        exitCode,
    };
}

export function parseAriadaError(stderr: string): AriadaCliErrorPayload {
    const lines = stderr
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .reverse();
    for (const line of lines) {
        try {
            const value = JSON.parse(line);
            if (isRecord(value) && typeof value['message'] === 'string') {
                return {
                    code: typeof value['code'] === 'string' ? value['code'] : 'E_ARIADA_CLI',
                    message: value['message'],
                    details: value['details'],
                };
            }
        }
        catch {
            // Ariada emits structured errors as single-line JSON; skip non-JSON diagnostics.
        }
    }
    return {
        code: 'E_ARIADA_CLI',
        message: stderr.trim() || 'Ariada CLI failed without an error message',
        details: undefined,
    };
}
