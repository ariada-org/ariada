// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/reporters.js` and `dist/reporters.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { PageResult, Pa11yIssue, ReporterName } from './contracts.js';
import { sortPa11yIssues } from './translate.js';
function normalizeWhitespace(value: string): string {
    return value.replace(/\s+/g, ' ').trim();
}
function orderedResults(results: readonly PageResult[]): PageResult[] {
    return results.map((result) => ({
        pageUrl: result.pageUrl,
        issues: sortPa11yIssues(result.issues)
    }));
}
function flattenIssues(results: readonly PageResult[]): Pa11yIssue[] {
    return orderedResults(results).flatMap((result) => result.issues);
}
function renderIssue(issue: Pa11yIssue): string {
    const label = issue.type === 'error'
        ? 'Error'
        : issue.type === 'warning'
            ? 'Warning'
            : 'Notice';
    return [
        ` * ${label}: ${normalizeWhitespace(issue.message)}`,
        `   |-- ${issue.code}`,
        `   |-- ${normalizeWhitespace(issue.selector)}`,
        `   \`-- ${normalizeWhitespace(issue.context) || '[no context]'}`
    ].join('\n');
}
function renderTotals(issues: readonly Pa11yIssue[]): string {
    const labels = {
        error: 'Error',
        warning: 'Warning',
        notice: 'Notice'
    };
    const output: string[] = [];
    for (const type of ['error', 'warning', 'notice'] as const) {
        const count = issues.filter((issue) => issue.type === type).length;
        if (count > 0) {
            output.push(`${count} ${labels[type]}${count === 1 ? '' : 's'}`);
        }
    }
    return output.join('\n');
}
export function renderCli(results: readonly PageResult[]): string {
    const sections = ['Welcome to Pa11y'];
    for (const result of orderedResults(results)) {
        if (result.issues.length === 0) {
            sections.push(`Results for URL: ${result.pageUrl}\n\nNo issues found!`);
            continue;
        }
        sections.push([
            `Results for URL: ${result.pageUrl}`,
            result.issues.map(renderIssue).join('\n'),
            renderTotals(result.issues)
        ].join('\n\n'));
    }
    return `${sections.join('\n\n')}\n`;
}
export function renderJson(results: readonly PageResult[]): string {
    return `${JSON.stringify(flattenIssues(results), null, 2)}\n`;
}
function csvField(value: string): string {
    const normalized = value.replace(/\r\n?/g, '\n').replaceAll('"', '""');
    return `"${normalized}"`;
}
export function renderCsv(results: readonly PageResult[]): string {
    const rows = ['"type","code","message","context","selector"'];
    for (const issue of flattenIssues(results)) {
        rows.push([
            issue.type,
            issue.code,
            issue.message,
            issue.context,
            issue.selector
        ]
            .map(csvField)
            .join(','));
    }
    return `${rows.join('\n')}\n`;
}
export function renderReporter(reporter: ReporterName, results: readonly PageResult[]): string {
    switch (reporter) {
        case 'cli':
            return renderCli(results);
        case 'json':
            return renderJson(results);
        case 'csv':
            return renderCsv(results);
    }
}
