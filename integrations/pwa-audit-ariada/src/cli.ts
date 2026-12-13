// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { resolve } from 'node:path';

import { exitCodeForReport, REPORT_FILE_NAME, runPwaAudit } from './audit.js';
import { loadConfig } from './config.js';
import type { AuditMode } from './contracts.js';

const VERSION = '0.1.0';
const HELP = `Usage: pwa-audit-ariada [options]

Options:
  --config <path>       Config JSON (default: pwa-audit.config.json)
  --mode <gate|report>  Override configured mode
  --output-dir <path>   Override configured output directory
  --help                Show help
  --version             Show version
`;

export interface ParsedCliArguments {
    readonly action: 'run' | 'help' | 'version';
    readonly configPath: string;
    readonly mode?: AuditMode;
    readonly outputDirectory?: string;
}

export interface CliIo {
    readonly stdout: {
        write(chunk: string): void;
    };
    readonly stderr: {
        write(chunk: string): void;
    };
    readonly cwd: string;
}

const DEFAULT_CONFIG_PATH = 'pwa-audit.config.json';
const VALUE_OPTIONS = new Set(['--config', '--mode', '--output-dir']);

interface RunArgumentValues {
    configPath: string;
    mode?: AuditMode;
    outputDirectory?: string;
}

function valueAfter(argv: readonly string[], index: number): string {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('-')) {
        throw new Error(`Missing value for ${argv[index] ?? 'option'}.`);
    }
    return value;
}

function soleFlagAction(argv: readonly string[]): 'help' | 'version' | undefined {
    if (argv.length !== 1)
        return undefined;
    if (argv[0] === '--help' || argv[0] === '-h')
        return 'help';
    if (argv[0] === '--version' || argv[0] === '-v')
        return 'version';
    return undefined;
}

function knownOption(argument: string | undefined): string {
    if (argument === undefined || !VALUE_OPTIONS.has(argument)) {
        throw new Error(`Unknown option: ${argument ?? ''}.`);
    }
    return argument;
}

function claimOption(argument: string, seen: Set<string>): void {
    if (seen.has(argument)) {
        throw new Error(`Duplicate option: ${argument}.`);
    }
    seen.add(argument);
}

function checkedMode(value: string): AuditMode {
    if (value !== 'gate' && value !== 'report') {
        throw new Error('--mode must be gate or report.');
    }
    return value;
}

function applyOption(values: RunArgumentValues, argument: string, value: string): void {
    if (argument === '--config')
        values.configPath = value;
    if (argument === '--output-dir')
        values.outputDirectory = value;
    if (argument === '--mode')
        values.mode = checkedMode(value);
}

export function parseCliArguments(argv: readonly string[]): ParsedCliArguments {
    const soleAction = soleFlagAction(argv);
    if (soleAction !== undefined) {
        return { action: soleAction, configPath: DEFAULT_CONFIG_PATH };
    }
    const values: RunArgumentValues = { configPath: DEFAULT_CONFIG_PATH };
    const seen = new Set<string>();
    for (let index = 0; index < argv.length; index += 1) {
        const argument = knownOption(argv[index]);
        claimOption(argument, seen);
        const value = valueAfter(argv, index);
        index += 1;
        applyOption(values, argument, value);
    }
    return {
        action: 'run',
        configPath: values.configPath,
        ...(values.mode === undefined ? {} : { mode: values.mode }),
        ...(values.outputDirectory === undefined ? {} : { outputDirectory: values.outputDirectory })
    };
}

export async function runCli(argv: readonly string[], io: CliIo = {
    stdout: process.stdout,
    stderr: process.stderr,
    cwd: process.cwd()
}): Promise<0 | 1 | 2> {
    try {
        const parsed = parseCliArguments(argv);
        if (parsed.action === 'help') {
            io.stdout.write(HELP);
            return 0;
        }
        if (parsed.action === 'version') {
            io.stdout.write(`${VERSION}\n`);
            return 0;
        }
        const config = await loadConfig(resolve(io.cwd, parsed.configPath));
        const options = {
            ...config,
            ...(parsed.mode === undefined ? {} : { mode: parsed.mode }),
            ...(parsed.outputDirectory === undefined
                ? {}
                : { outputDirectory: resolve(io.cwd, parsed.outputDirectory) })
        };
        const report = await runPwaAudit(options);
        const reportPath = resolve(options.outputDirectory, REPORT_FILE_NAME);
        io.stdout.write(`PWA audit ${report.conclusion}: ${report.summary.manifestFindingCount} manifest finding(s), ${report.summary.domFindingCount} DOM finding(s); report: ${reportPath}\n`);
        if (report.conclusion === 'error') {
            for (const scan of report.scans) {
                if (scan.error) {
                    io.stderr.write(`${scan.target}: ${scan.error}\n`);
                }
            }
        }
        return exitCodeForReport(report);
    }
    catch (error) {
        io.stderr.write(`pwa-audit-ariada: ${error instanceof Error ? error.message : String(error)}\n`);
        return 2;
    }
}
