#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { MailchimpAriadaError } from './errors.js';
import { scanMailchimpExport, scanMailchimpUrl } from './integration.js';
import type { BrowserName, MailchimpScanOptions, Severity } from './types.js';

const USAGE = `Usage:
  mailchimp-ariada scan-url <published-url> [options]
  mailchimp-ariada scan-export <campaign.html> [options]

Options:
  --out <path>                       Output JSON (default: ariada-mailchimp-scan.json)
  --browser <chromium|firefox|webkit>
  --severity-threshold <level>       minor|moderate|serious|critical
  --navigation-timeout-ms <ms>       Default: 30000
  --process-timeout-ms <ms>          Default: 60000
  --help
`;

function optionValue(args: string[], index: number, flag: string): string {
    const result = args[index + 1];
    if (result === undefined || result.startsWith('--'))
        throw new Error(`Missing value for ${flag}`);
    return result;
}

function integer(value: string, flag: string): number {
    const result = Number(value);
    if (!Number.isInteger(result) || result <= 0)
        throw new Error(`${flag} must be a positive integer`);
    return result;
}

interface ParsedCli {
    readonly command: 'scan-url' | 'scan-export';
    readonly target: string;
    readonly out: string;
    readonly options: MailchimpScanOptions;
}

interface OptionState {
    out: string;
    browser: BrowserName | undefined;
    severityThreshold: Severity | undefined;
    navigationTimeoutMs: number | undefined;
    processTimeoutMs: number | undefined;
}

function applyOption(state: OptionState, flag: string, raw: string): void {
    if (flag === '--out')
        state.out = raw;
    else if (flag === '--browser')
        state.browser = raw as BrowserName;
    else if (flag === '--severity-threshold')
        state.severityThreshold = raw as Severity;
    else if (flag === '--navigation-timeout-ms')
        state.navigationTimeoutMs = integer(raw, flag);
    else if (flag === '--process-timeout-ms')
        state.processTimeoutMs = integer(raw, flag);
    else
        throw new Error(`Unknown option: ${flag}`);
}

function scanOptions(state: OptionState): MailchimpScanOptions {
    return {
        ...(state.browser === undefined ? {} : { browser: state.browser }),
        ...(state.severityThreshold === undefined ? {} : { severityThreshold: state.severityThreshold }),
        ...(state.navigationTimeoutMs === undefined ? {} : { navigationTimeoutMs: state.navigationTimeoutMs }),
        ...(state.processTimeoutMs === undefined ? {} : { processTimeoutMs: state.processTimeoutMs }),
    };
}

function parseCli(args: string[]): ParsedCli | undefined {
    if (args.length === 0 || args.includes('--help'))
        return undefined;
    const command = args[0];
    if (command !== 'scan-url' && command !== 'scan-export')
        throw new Error(`Unknown command: ${String(command)}`);
    const target = args[1];
    if (target === undefined || target.startsWith('--'))
        throw new Error(`Missing target for ${command}`);
    const state: OptionState = {
        out: 'ariada-mailchimp-scan.json',
        browser: undefined,
        severityThreshold: undefined,
        navigationTimeoutMs: undefined,
        processTimeoutMs: undefined,
    };
    const seen = new Set<string>();
    for (let index = 2; index < args.length; index += 2) {
        const flag = args[index];
        if (flag === undefined || !flag.startsWith('--'))
            throw new Error(`Unexpected argument: ${String(flag)}`);
        if (seen.has(flag))
            throw new Error(`Duplicate option: ${flag}`);
        seen.add(flag);
        applyOption(state, flag, optionValue(args, index, flag));
    }
    return {
        command,
        target,
        out: resolve(state.out),
        options: scanOptions(state),
    };
}

async function main(): Promise<void> {
    let parsed;
    try {
        parsed = parseCli(process.argv.slice(2));
    }
    catch (error) {
        process.stderr.write(`${(error as Error).message}\n\n${USAGE}`);
        process.exitCode = 2;
        return;
    }
    if (parsed === undefined) {
        process.stdout.write(USAGE);
        return;
    }
    try {
        const report = parsed.command === 'scan-url'
            ? await scanMailchimpUrl(parsed.target, parsed.options)
            : await scanMailchimpExport(parsed.target, parsed.options);
        await writeFile(parsed.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
        process.stdout.write(`Wrote ${parsed.out}\n${report.summary.total} finding(s); scanner exit ${report.exitCode}\n`);
        process.exitCode = report.exitCode;
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`mailchimp-ariada: ${message}\n`);
        process.exitCode =
            error instanceof MailchimpAriadaError &&
                (error.code === 'INVALID_INPUT' || error.code === 'FILE_INVALID')
                ? 2
                : 3;
    }
}

void main();
