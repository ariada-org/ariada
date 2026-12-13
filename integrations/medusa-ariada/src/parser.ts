// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/parser.js` and `dist/src/parser.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { PAGE_TYPES, type AriadaFinding, type AriadaSummary, type PageResult, type PageType, type Severity } from './types.js';

const RANK: Record<string, number> = { minor: 1, moderate: 2, serious: 3, critical: 4 };

export function parseAriadaReport(payload: unknown, urls: Partial<Record<string, string>> = {}, threshold: Severity = 'serious'): AriadaSummary {
    const source = payload && typeof payload === 'object' ? payload : {};
    const findings = collectFindings(source as Record<string, unknown>);
    const minRank = RANK[String(threshold).toLowerCase()] ?? RANK.serious;
    const blocking = findings.filter((finding) => RANK[String(finding.severity ?? finding.impact ?? 'moderate').toLowerCase()] >= minRank);
    const pages = PAGE_TYPES.map((pageType: PageType): PageResult => {
        const pageFindings = findings.filter((finding) => finding.pageType === pageType);
        return { pageType, url: urls[pageType] ?? '', findings: pageFindings, status: pageFindings.length ? 'fail' : 'pass' };
    });
    return { total: findings.length, blocking: blocking.length, shouldFail: blocking.length > 0, findings, pages };
}

function collectFindings(source: Record<string, unknown>): AriadaFinding[] {
    const found: AriadaFinding[] = [];
    const add = (value: unknown, pageType?: string): void => {
        if (Array.isArray(value))
            value.forEach((item) => add(item, pageType));
        else if (value && typeof value === 'object') {
            const record = value as AriadaFinding;
            if (typeof record.rule === 'string' || typeof record.message === 'string' || typeof record.id === 'string') {
                found.push({ ...record, pageType: record.pageType ?? pageType });
            }
            else
                Object.values(record).forEach((item) => add(item, pageType));
        }
    };
    add(source.report && typeof source.report === 'object' ? (source.report as { findings?: unknown }).findings : undefined);
    add(source.findings);
    add(source.pages);
    if (source.grid && typeof source.grid === 'object') {
        for (const [pageType, value] of Object.entries(source.grid as Record<string, unknown>))
            add(value, pageType);
    }
    return found;
}
