// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/admin-widget.js` and `dist/src/admin-widget.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { AriadaSummary } from './types.js';

export interface MedusaAdminWidgetModel {
    title: string;
    status: 'pass' | 'fail';
    totalFindings: number;
    blockingFindings: number;
    pages: AriadaSummary['pages'];
    topViolations: Array<{
        rule: string;
        count: number;
        eaaRelevant: boolean;
    }>;
    reportPath?: string;
}

export function createAdminWidgetModel(summary: AriadaSummary, reportPath?: string): MedusaAdminWidgetModel {
    const counts = new Map<string, { count: number; eaaRelevant: boolean }>();
    for (const finding of summary.findings) {
        const rule = finding.rule ?? finding.id ?? 'unknown';
        const current = counts.get(rule) ?? { count: 0, eaaRelevant: false };
        current.count += 1;
        current.eaaRelevant ||= finding.eaaRelevant === true || (finding.standards ?? []).some((item) => /eaa|en 301 549/i.test(item));
        counts.set(rule, current);
    }
    return {
        title: 'Ariada storefront accessibility',
        status: summary.shouldFail ? 'fail' : 'pass',
        totalFindings: summary.total,
        blockingFindings: summary.blocking,
        pages: summary.pages,
        topViolations: [...counts.entries()].map(([rule, value]) => ({ rule, ...value })).sort((a, b) => b.count - a.count || a.rule.localeCompare(b.rule)).slice(0, 5),
        reportPath,
    };
}

export const medusaAdminWidget = {
    id: 'ariada-storefront-findings',
    name: 'Ariada storefront findings',
    placement: 'product.list.before',
    dataHook: 'createAdminWidgetModel',
    createModel: createAdminWidgetModel,
} as const;
