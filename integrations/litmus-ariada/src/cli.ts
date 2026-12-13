#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

import { LitmusAriadaError } from './errors.js';
import { scanLitmusFile, scanLitmusHtml } from './scanner.js';
import { MAX_EMAIL_HTML_BYTES } from './server.js';
import type { BrowserChannel, BrowserName, LitmusScanOptions, Severity } from './types.js';

const USAGE = `Usage:
  litmus-ariada scan-file <email.html> [options]
  litmus-ariada scan-stdin [options]

Options:
  --out <path>                    Write cli-scan.v1 JSON to a file
  --browser <name>                chromium | firefox | webkit (default: chromium)
  --browser-channel <name>        Preinstalled Chromium channel, for example chrome
  --severity-threshold <level>    critical | serious | moderate | minor
  --timeout-ms <number>           Navigation timeout (default: 30000)
  --process-timeout-ms <number>   Worker timeout (default: 75000)
  -h, --help                      Show this help
`;

function valueAfter(args: readonly string[], index: number, option: string): string {
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--'))
        throw new LitmusAriadaError('INVALID_INPUT', `${option} requires a value`);
    return value;
}

function parsePositiveInteger(value: string, option: string): number {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0)
        throw new LitmusAriadaError('INVALID_INPUT', `${option} requires a positive integer`);
    return parsed;
}

interface ParsedArguments {
    readonly command: string;
    readonly input: string | undefined;
    readonly output: string | undefined;
    readonly options: LitmusScanOptions;
}

interface OptionState {
    output: string | undefined;
    options: {
        browser?: BrowserName;
        browserChannel?: BrowserChannel;
        severityThreshold?: Severity;
        navigationTimeoutMs?: number;
        processTimeoutMs?: number;
    };
}

function applyOption(state: OptionState, option: string, value: string): void {
    if (option === '--out')
        state.output = resolve(value);
    else if (option === '--browser')
        state.options.browser = value as BrowserName;
    else if (option === '--browser-channel')
        state.options.browserChannel = value as BrowserChannel;
    else if (option === '--severity-threshold')
        state.options.severityThreshold = value as Severity;
    else if (option === '--timeout-ms')
        state.options.navigationTimeoutMs = parsePositiveInteger(value, option);
    else if (option === '--process-timeout-ms')
        state.options.processTimeoutMs = parsePositiveInteger(value, option);
    else
        throw new LitmusAriadaError('INVALID_INPUT', `Unknown option: ${option}`);
}

function parseCommandInput(args: readonly string[], command: string): { input: string | undefined; index: number } {
    let index = 1;
    let input: string | undefined;
    if (command === 'scan-file') {
        input = args[index];
        if (input === undefined || input.startsWith('--'))
            throw new LitmusAriadaError('INVALID_INPUT', 'scan-file requires an HTML path');
        index += 1;
    }
    return { input, index };
}

function parseArguments(args: readonly string[]): ParsedArguments | 'help' {
    if (args.length === 0 || args.includes('--help') || args.includes('-h'))
        return 'help';
    const command = args[0];
    if (command !== 'scan-file' && command !== 'scan-stdin')
        throw new LitmusAriadaError('INVALID_INPUT', `Unknown command: ${String(command)}`);
    const { input, index: startIndex } = parseCommandInput(args, command);
    const state: OptionState = { output: undefined, options: {} };
    let index = startIndex;
    while (index < args.length) {
        const option = args[index];
        if (option === undefined)
            break;
        const value = valueAfter(args, index, option);
        applyOption(state, option, value);
        index += 2;
    }
    return { command, input, output: state.output, options: state.options };
}

async function readStdin(): Promise<string> {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of process.stdin) {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        bytes += buffer.byteLength;
        if (bytes > MAX_EMAIL_HTML_BYTES)
            throw new LitmusAriadaError('INVALID_INPUT', `stdin exceeds ${MAX_EMAIL_HTML_BYTES} bytes`);
        chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<number> {
    const parsed = parseArguments(process.argv.slice(2));
    if (parsed === 'help') {
        process.stdout.write(USAGE);
        return 0;
    }
    const scan = parsed.command === 'scan-file'
        ? await scanLitmusFile(parsed.input as string, parsed.options)
        : await scanLitmusHtml(await readStdin(), parsed.options);
    const output = `${JSON.stringify(scan, null, 2)}\n`;
    if (parsed.output === undefined)
        process.stdout.write(output);
    else {
        await mkdir(dirname(parsed.output), { recursive: true });
        await writeFile(parsed.output, output, 'utf8');
        process.stdout.write(`Wrote ${parsed.output}\n`);
    }
    return scan.exitCode;
}

try {
    process.exitCode = await main();
}
catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = error instanceof LitmusAriadaError && error.code === 'INVALID_INPUT' ? 2 : 3;
}
