// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { invokeAriada, type AriadaInvocationOptions } from './ariada.js';
import { loadAdapterPlan, parseCliArguments } from './config.js';
import type { AriadaCommand, Pa11yIssue, Pa11yLevel, PageResult, ScanJob, SubprocessRunner, WritableOutput } from './contracts.js';
import { renderReporter } from './reporters.js';
export const VERSION = '0.1.0';
export const HELP = `Usage: pa11y-ariada [options] <url...>

Pa11y-compatible translation layer over @ariada-org/cli.

Options:
  -c, --config <path>       JSON .pa11yci-compatible config
  -r, --reporter <name>     cli (default), json, or csv
  -j, --json                shorthand for --reporter json
  -s, --standard <name>     WCAG2AA compatibility label only
  -t, --timeout <ms>        Ariada navigation timeout in milliseconds
  -l, --level <level>       error (default), warning, or notice
  -T, --threshold <number>  permitted issues at the failure level
  -i, --ignore <value>      issue type/code; repeat or separate with semicolons
      --include-warnings    include warnings in reporter output
      --include-notices     include notices in reporter output
      --browser <name>      chromium (default), firefox, or webkit
  -V, --version             print adapter version
  -h, --help                print this help
`;
const LEVEL_CODE = {
    error: 1,
    warning: 2,
    notice: 3
};
export interface CliDependencies {
    cwd?: string;
    stdout?: WritableOutput;
    stderr?: WritableOutput;
    ariadaCommand?: AriadaCommand;
    subprocessRunner?: SubprocessRunner;
    temporaryDirectoryRoot?: string;
}
function filterIssues(job: ScanJob, issues: readonly Pa11yIssue[]): Pa11yIssue[] {
    const ignored = new Set(job.ignore);
    const ignoredLowercase = new Set(job.ignore.map((entry) => entry.toLowerCase()));
    return issues.filter((issue) => {
        if (ignored.has(issue.code) ||
            ignoredLowercase.has(issue.type.toLowerCase())) {
            return false;
        }
        if (issue.type === 'warning') {
            return job.includeWarnings;
        }
        if (issue.type === 'notice') {
            return job.includeNotices;
        }
        return true;
    });
}
function countFailingIssues(results: readonly PageResult[], level: Pa11yLevel): number {
    const maximumTypeCode = LEVEL_CODE[level];
    return results.reduce((total, result) => total +
        result.issues.filter((issue) => issue.typeCode <= maximumTypeCode).length, 0);
}
export async function runCli(argv: readonly string[], dependencies: CliDependencies = {}): Promise<number> {
    const cwd = dependencies.cwd ?? process.cwd();
    const stdout = dependencies.stdout ?? process.stdout;
    const stderr = dependencies.stderr ?? process.stderr;
    try {
        const parsed = parseCliArguments(argv);
        if (parsed.mode === 'help') {
            stdout.write(HELP);
            return 0;
        }
        if (parsed.mode === 'version') {
            stdout.write(`pa11y-ariada ${VERSION}\n`);
            return 0;
        }
        const plan = await loadAdapterPlan(parsed, { cwd });
        const results: PageResult[] = [];
        for (const job of plan.jobs) {
            const result = await invokeAriada(job, {
                cwd,
                command: dependencies.ariadaCommand,
                subprocessRunner: dependencies.subprocessRunner,
                temporaryDirectoryRoot: dependencies.temporaryDirectoryRoot
            } as AriadaInvocationOptions);
            results.push({
                pageUrl: result.pageUrl,
                issues: filterIssues(job, result.issues)
            });
        }
        stdout.write(renderReporter(plan.reporter, results));
        return countFailingIssues(results, plan.level) > plan.threshold ? 2 : 0;
    }
    catch (error) {
        stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
        return 1;
    }
}
export { invokeAriada, resolveInstalledAriadaCommand, spawnSubprocess } from './ariada.js';
export { loadAdapterPlan, parseCliArguments } from './config.js';
export { renderCli, renderCsv, renderJson, renderReporter } from './reporters.js';
export { sortPa11yIssues, translateAriadaEnvelope } from './translate.js';
export type { AdapterPlan, AriadaBrowser, AriadaCommand, AriadaScanOptions, AriadaSeverity, PageResult, Pa11yIssue, Pa11yIssueType, Pa11yIssueTypeCode, Pa11yLevel, ParsedCliArguments, ReporterName, ScanJob, SubprocessRequest, SubprocessResult, SubprocessRunner, WritableOutput } from './contracts.js';
