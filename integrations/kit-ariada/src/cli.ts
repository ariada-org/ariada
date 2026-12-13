#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { KitTargetError } from './kit.js';
import { scanKitTarget, ScannerProcessError, type AriadaBrowser, type SeverityThreshold } from './runner.js';

interface ParsedArgs {
    target: string;
    allowCustomDomain: boolean;
    outputDir?: string;
    browser?: AriadaBrowser;
    severityThreshold?: SeverityThreshold;
    timeoutMs?: number;
}

const USAGE = `kit-ariada scan <public-url|broadcast.html> [options]

Options:
  --output-dir <path>          Artifact directory (default: ariada-kit-output)
  --browser <name>            chromium, firefox, or webkit (default: chromium)
  --severity-threshold <name> minor, moderate, serious, or critical (default: moderate)
  --timeout-ms <number>       Navigation timeout, 100..300000 (default: 30000)
  --allow-custom-domain       Confirm that an unrecognized host is served by Kit
  --help                      Show this help
`;

function applyValuedOption(result: ParsedArgs, flag: string | undefined, value: string): void {
    if (flag === '--output-dir')
        result.outputDir = value;
    else if (flag === '--browser' && ['chromium', 'firefox', 'webkit'].includes(value))
        result.browser = value as AriadaBrowser;
    else if (flag === '--severity-threshold' && ['minor', 'moderate', 'serious', 'critical'].includes(value)) {
        result.severityThreshold = value as SeverityThreshold;
    }
    else if (flag === '--timeout-ms' && /^\d+$/u.test(value))
        result.timeoutMs = Number(value);
    else
        throw new KitTargetError(`Unknown or invalid option: ${flag ?? '<missing>'}.`);
}

function parseArgs(argv: string[]): ParsedArgs | null {
    if (argv.includes('--help') || argv[0] === 'help')
        return null;
    if (argv[0] !== 'scan' || argv[1] === undefined)
        throw new KitTargetError('Expected: kit-ariada scan <target>.');
    const target = argv[1];
    const result: ParsedArgs = { target, allowCustomDomain: false };
    for (let index = 2; index < argv.length; index += 1) {
        const flag = argv[index];
        if (flag === '--allow-custom-domain') {
            result.allowCustomDomain = true;
            continue;
        }
        const value = argv[index + 1];
        if (value === undefined)
            throw new KitTargetError(`Missing value for ${flag ?? 'option'}.`);
        index += 1;
        applyValuedOption(result, flag, value);
    }
    return result;
}

try {
    const args = parseArgs(process.argv.slice(2));
    if (args === null) {
        process.stdout.write(USAGE);
    }
    else {
        const outcome = await scanKitTarget(args.target, {
            ...(args.outputDir === undefined ? {} : { outputDir: args.outputDir }),
            ...(args.browser === undefined ? {} : { browser: args.browser }),
            ...(args.severityThreshold === undefined ? {} : { severityThreshold: args.severityThreshold }),
            ...(args.timeoutMs === undefined ? {} : { timeoutMs: args.timeoutMs }),
            allowCustomDomain: args.allowCustomDomain,
        });
        process.stdout.write(`${JSON.stringify({
            recipe: outcome.recipe,
            source: outcome.source,
            surface: outcome.surface,
            url: outcome.report.url,
            summary: outcome.report.summary,
            exitCode: outcome.report.exitCode,
        }, null, 2)}\n`);
        process.exitCode = outcome.report.exitCode;
    }
}
catch (error) {
    const invalidInput = error instanceof KitTargetError;
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = invalidInput ? 2 : error instanceof ScannerProcessError ? 3 : 3;
}
