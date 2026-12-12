#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

import { resolveExitCodeMapping } from './config.js';
import { RenderAriadaError } from './errors.js';
import { parsePort, startHealthServer } from './health.js';
import { ARIADA_BROWSERS, ARIADA_SEVERITIES, GATE_MODES, RUN_PHASES } from './types.js';
import { runRenderScan, type WrapperDependencies } from './wrapper.js';

interface Io {
    readonly stdout: NodeJS.WritableStream;
    readonly stderr: NodeJS.WritableStream;
}

const HELP = `render-ariada

Usage:
  render-ariada scan [options]
  render-ariada serve

Scan options:
  --target <http(s)-url>       Scan a deployed URL
  --build-output <directory>   Serve and scan a static build directory
  --output-dir <directory>     Ariada and wrapper report directory
  --mode <gate|report-only>    Map violations to blocking or success
  --phase <phase>              build, pre-deploy, post-deploy, scheduled, manual
  --severity-threshold <level> minor, moderate, serious, critical
  --browser <name>             chromium, firefox, webkit
  --timeout-ms <milliseconds>  Ariada navigation timeout
`;

function enumValue<T extends string>(name: string, value: string, allowed: readonly T[]): T {
    if (allowed.includes(value as T))
        return value as T;
    throw new RenderAriadaError('E_CONFIGURATION', `${name} must be one of: ${allowed.join(', ')}`, { value });
}

function positiveInteger(name: string, value: string): number {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
        throw new RenderAriadaError('E_CONFIGURATION', `${name} must be a positive integer`, {
            value,
        });
    }
    return parsed;
}

function bestEffortErrorExitCode(env: NodeJS.ProcessEnv): number {
    try {
        const mode = enumValue('ARIADA_GATE_MODE', env['ARIADA_GATE_MODE'] ?? 'gate', GATE_MODES);
        return resolveExitCodeMapping(mode, env).error;
    }
    catch {
        return 2;
    }
}

async function runScanCommand(args: readonly string[], env: NodeJS.ProcessEnv, io: Io, dependencies: Partial<WrapperDependencies>): Promise<number> {
    const { values } = parseArgs({
        args: [...args],
        strict: true,
        allowPositionals: false,
        options: {
            target: { type: 'string' },
            'build-output': { type: 'string' },
            'output-dir': { type: 'string' },
            mode: { type: 'string' },
            phase: { type: 'string' },
            'severity-threshold': { type: 'string' },
            browser: { type: 'string' },
            'timeout-ms': { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
    });
    if (values['help'] === true) {
        io.stdout.write(HELP);
        return 0;
    }
    const mode = enumValue('--mode', values['mode'] ?? env['ARIADA_GATE_MODE'] ?? 'gate', GATE_MODES);
    const phase = enumValue('--phase', values['phase'] ?? env['ARIADA_PHASE'] ?? 'manual', RUN_PHASES);
    const severityThreshold = enumValue('--severity-threshold', values['severity-threshold'] ?? env['ARIADA_SEVERITY_THRESHOLD'] ?? 'serious', ARIADA_SEVERITIES);
    const browser = enumValue('--browser', values['browser'] ?? env['ARIADA_BROWSER'] ?? 'chromium', ARIADA_BROWSERS);
    const timeoutMs = positiveInteger('--timeout-ms', values['timeout-ms'] ?? env['ARIADA_TIMEOUT_MS'] ?? '30000');
    const exitCodeMapping = resolveExitCodeMapping(mode, env);
    const result = await runRenderScan({
        targetUrl: values['target'],
        buildOutput: values['build-output'],
        outputDir: values['output-dir'],
        mode,
        phase,
        severityThreshold,
        browser,
        timeoutMs,
        exitCodeMapping,
        env,
    }, dependencies);
    io.stdout.write(`${JSON.stringify(result.report)}\n`);
    return result.report.wrapperExitCode;
}

async function runServeCommand(env: NodeJS.ProcessEnv, io: Io): Promise<number> {
    const port = parsePort(env['PORT']);
    const server = await startHealthServer(port);
    io.stdout.write(`${JSON.stringify({ level: 'info', event: 'listening', port })}\n`);
    const shutdown = () => {
        server.close(() => {
            process.exitCode = 0;
        });
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    return 0;
}

export async function main(args: readonly string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env, io: Io = { stdout: process.stdout, stderr: process.stderr }, dependencies: Partial<WrapperDependencies> = {}): Promise<number> {
    const [command, ...rest] = args;
    if (command === undefined || command === '--help' || command === '-h') {
        io.stdout.write(HELP);
        return 0;
    }
    try {
        if (command === 'scan')
            return await runScanCommand(rest, env, io, dependencies);
        if (command === 'serve')
            return await runServeCommand(env, io);
        throw new RenderAriadaError('E_CONFIGURATION', `Unknown command: ${command}`);
    }
    catch (error) {
        const payload = error instanceof RenderAriadaError
            ? { level: 'error', code: error.code, message: error.message, details: error.details }
            : {
                level: 'error',
                code: 'E_INTERNAL',
                message: error instanceof Error ? error.message : String(error),
            };
        io.stderr.write(`${JSON.stringify(payload)}\n`);
        return bestEffortErrorExitCode(env);
    }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
    void main().then((exitCode) => {
        process.exitCode = exitCode;
    });
}
