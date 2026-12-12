// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada.js` and `dist/ariada.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { parseAriadaScanJson, type AriadaScanEnvelope } from './ariada-json';
import type { AriadaBrowser, AriadaSeverity } from './config';
import { runProcess, type ProcessResult, type ProcessRunner } from './process';

export interface AriadaExecutable {
    readonly command: string;
    readonly argsPrefix: readonly string[];
}

export interface AriadaInvocationOptions {
    readonly targetUrl: string;
    readonly outputDir: string;
    readonly cwd: string;
    readonly browser: AriadaBrowser;
    readonly severityThreshold: AriadaSeverity;
    readonly timeoutMs: number;
    readonly runner?: ProcessRunner;
    readonly executable?: AriadaExecutable;
}

export interface AriadaInvocationResult {
    readonly envelope: AriadaScanEnvelope;
    readonly artifactPath: string;
    readonly process: ProcessResult;
}

export class AriadaInvocationError extends Error {
    readonly result: ProcessResult;

    constructor(message: string, result: ProcessResult) {
        super(message);
        this.name = 'AriadaInvocationError';
        this.result = result;
    }
}

export function resolveAriadaExecutable(): AriadaExecutable {
    const localRequire = createRequire(__filename);
    const searchPaths = localRequire.resolve.paths('@ariada-org/cli') ?? [];
    for (const searchPath of searchPaths) {
        const binary = join(searchPath, '@ariada-org', 'cli', 'dist', 'bin.js');
        if (existsSync(binary)) {
            return { command: process.execPath, argsPrefix: [binary] };
        }
    }
    throw new Error('Unable to resolve the installed @ariada-org/cli dist/bin.js');
}

function invocationError(result: ProcessResult): AriadaInvocationError {
    const detail = result.stderr.trim() || result.stdout.trim() || 'no subprocess output';
    return new AriadaInvocationError(`Ariada CLI failed with exit code ${String(result.exitCode)}${result.signal ? ` (signal ${result.signal})` : ''}: ${detail}`, result);
}

export async function invokeAriadaCli(options: AriadaInvocationOptions): Promise<AriadaInvocationResult> {
    const runner = options.runner ?? runProcess;
    const executable = options.executable ?? resolveAriadaExecutable();
    const outputDir = resolve(options.outputDir);
    const artifactPath = join(outputDir, 'scan.json');
    await rm(artifactPath, { force: true });
    const args = [
        ...executable.argsPrefix,
        'scan',
        options.targetUrl,
        '--format',
        'json',
        '--output-dir',
        outputDir,
        '--browser',
        options.browser,
        '--severity-threshold',
        options.severityThreshold,
        '--timeout-ms',
        String(options.timeoutMs),
    ];
    const processResult = await runner({
        command: executable.command,
        args,
        cwd: options.cwd,
        timeoutMs: options.timeoutMs + 30_000,
        maxOutputBytes: 1_048_576,
    });
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
        throw invocationError(processResult);
    }
    let json;
    try {
        json = await readFile(artifactPath, 'utf8');
    }
    catch (error) {
        throw new AriadaInvocationError(`Ariada CLI did not produce ${artifactPath}: ${error instanceof Error ? error.message : String(error)}`, processResult);
    }
    const envelope = parseAriadaScanJson(json, options.targetUrl);
    if (envelope.exitCode !== processResult.exitCode) {
        throw new AriadaInvocationError(`Ariada process exit code ${processResult.exitCode} does not match scan.json exitCode ${envelope.exitCode}`, processResult);
    }
    return { envelope, artifactPath, process: processResult };
}
