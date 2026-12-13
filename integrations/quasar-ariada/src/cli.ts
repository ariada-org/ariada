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

import { AriadaGateError, QuasarAriadaError } from './errors.js';
import { runQuasarAriada } from './integration.js';
import type { AriadaBrowser, AriadaMode, AriadaSeverity, QuasarAriadaOptions, QuasarMode } from './types.js';
const HELP = `Usage: quasar-ariada [gate|report] [options]

Options:
  --project-root <path>   Quasar project root (default: current directory)
  --url <http(s)-url>     Scan an already served URL
  --output-dir <path>     Scan an explicit Quasar output directory
  --quasar-mode <mode>    auto | spa | pwa | ssr | dist
  --report-dir <path>     Report directory inside project root
  --browser <name>        chromium | firefox | webkit
  --severity <level>      minor | moderate | serious | critical
  --timeout-ms <number>   Navigation timeout (1000..300000)
  --config <path>         JSON config path (default: ariada.quasar.json)
  --cli-path <path>       Explicit @ariada-org/cli dist/bin.js
  --help                  Show this help
`;
export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
    try {
        const options = parseArguments(argv);
        if (options === 'help') {
            process.stdout.write(HELP);
            return 0;
        }
        const result = await runQuasarAriada(options);
        process.stdout.write(`${JSON.stringify({
            mode: result.mode,
            passed: result.passed,
            findingCount: result.findingCount,
            url: result.url,
            reportPath: result.reportPath,
        })}\n`);
        return 0;
    }
    catch (error) {
        if (error instanceof AriadaGateError) {
            process.stderr.write(`${JSON.stringify({
                level: 'error',
                code: error.code,
                message: error.message,
                findingCount: error.result.findingCount,
                reportPath: error.result.reportPath,
            })}\n`);
            return 1;
        }
        const code = error instanceof QuasarAriadaError ? error.code : 'E_INTERNAL';
        const message = error instanceof Error ? error.message : String(error);
        process.stderr.write(`${JSON.stringify({ level: 'error', code, message })}\n`);
        return 2;
    }
}
function valueAfter(argv: string[], index: number, flag: string | undefined): string {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--'))
        throw new QuasarAriadaError('E_CONFIG', `${flag} requires a value`);
    return value;
}
function applyQuasarMode(options: QuasarAriadaOptions, value: string): void {
    if (!['auto', 'spa', 'pwa', 'ssr', 'dist'].includes(value))
        throw new QuasarAriadaError('E_CONFIG', 'Invalid --quasar-mode');
    options.quasarMode = value as QuasarMode;
}
function applyBrowser(options: QuasarAriadaOptions, value: string): void {
    if (!['chromium', 'firefox', 'webkit'].includes(value))
        throw new QuasarAriadaError('E_CONFIG', 'Invalid --browser');
    options.browser = value as AriadaBrowser;
}
function applySeverity(options: QuasarAriadaOptions, value: string): void {
    if (!['minor', 'moderate', 'serious', 'critical'].includes(value))
        throw new QuasarAriadaError('E_CONFIG', 'Invalid --severity');
    options.severityThreshold = value as AriadaSeverity;
}
function applyTimeoutMs(options: QuasarAriadaOptions, value: string): void {
    const timeoutMs = Number(value);
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 300_000) {
        throw new QuasarAriadaError('E_CONFIG', 'Invalid --timeout-ms');
    }
    options.timeoutMs = timeoutMs;
}
function applyOption(options: QuasarAriadaOptions, flag: string | undefined, value: string): void {
    switch (flag) {
        case '--project-root':
            options.projectRoot = value;
            break;
        case '--url':
            options.url = value;
            break;
        case '--output-dir':
            options.outputDir = value;
            break;
        case '--quasar-mode':
            applyQuasarMode(options, value);
            break;
        case '--report-dir':
            options.reportDir = value;
            break;
        case '--browser':
            applyBrowser(options, value);
            break;
        case '--severity':
            applySeverity(options, value);
            break;
        case '--timeout-ms':
            applyTimeoutMs(options, value);
            break;
        case '--config':
            options.configFile = value;
            break;
        case '--cli-path':
            options.cli = { command: process.execPath, prefixArgs: [value] };
            break;
        default:
            throw new QuasarAriadaError('E_CONFIG', `Unknown argument: ${flag ?? ''}`);
    }
}
function parseArguments(argv: string[]): QuasarAriadaOptions | 'help' {
    const options: QuasarAriadaOptions = {};
    let index = 0;
    if (argv[0] === 'gate' || argv[0] === 'report') {
        options.mode = argv[0] as AriadaMode;
        index = 1;
    }
    while (index < argv.length) {
        const flag = argv[index];
        if (flag === '--help' || flag === '-h')
            return 'help';
        const value = valueAfter(argv, index, flag);
        applyOption(options, flag, value);
        index += 2;
    }
    return options;
}
void main().then((exitCode) => {
    process.exitCode = exitCode;
});