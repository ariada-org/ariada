// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/wrapper.js` and `dist/wrapper.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseAriadaError, parseAriadaScanJson } from './ariada-json.js';
import { mapAriadaExitCode, resolveExitCodeMapping, resolveOutputDirectory, resolveScanTarget } from './config.js';
import { AriadaExecutionError } from './errors.js';
import { startBuildOutputServer } from './static-target.js';
import { runSubprocess } from './subprocess.js';
import type { LocalTargetServer, ProcessRunner, RenderScanOptions, RenderScanResult } from './types.js';

const ARIADA_SCAN_FILE = 'scan.json';
const WRAPPER_REPORT_FILE = 'render-result.json';
const DEFAULT_MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const PROCESS_GRACE_MS = 30_000;

export function resolveAriadaCliBin(): string {
    const libraryEntry = fileURLToPath(import.meta.resolve('@ariada-org/cli'));
    return resolve(dirname(libraryEntry), 'bin.js');
}

function resolveDependencies(injected: Partial<WrapperDependencies>): WrapperDependencies {
    return {
        runProcess: injected.runProcess ?? runSubprocess,
        readTextFile: injected.readTextFile ?? (async (path: string) => await readFile(path, 'utf8')),
        writeTextFile: injected.writeTextFile ??
            (async (path: string, contents: string) => await writeFile(path, contents, 'utf8')),
        makeDirectory: injected.makeDirectory ??
            (async (path: string) => {
                await mkdir(path, { recursive: true });
            }),
        startLocalTarget: injected.startLocalTarget ?? startBuildOutputServer,
        cliBinPath: injected.cliBinPath ?? resolveAriadaCliBin(),
    };
}

export interface WrapperDependencies {
    readonly runProcess: ProcessRunner;
    readonly readTextFile: (path: string) => Promise<string>;
    readonly writeTextFile: (path: string, contents: string) => Promise<void>;
    readonly makeDirectory: (path: string) => Promise<void>;
    readonly startLocalTarget: (directory: string) => Promise<LocalTargetServer>;
    readonly cliBinPath: string;
}

export async function runRenderScan(options: RenderScanOptions, injected: Partial<WrapperDependencies> = {}): Promise<RenderScanResult> {
    const dependencies = resolveDependencies(injected);
    const cwd = options.cwd ?? process.cwd();
    const env = options.env ?? process.env;
    const target = resolveScanTarget({ targetUrl: options.targetUrl, buildOutput: options.buildOutput }, env, cwd);
    const outputDirectory = resolveOutputDirectory(options.outputDir, env, cwd);
    const ariadaReportFile = join(outputDirectory, ARIADA_SCAN_FILE);
    const wrapperReportFile = join(outputDirectory, WRAPPER_REPORT_FILE);
    const exitCodeMapping = options.exitCodeMapping ?? resolveExitCodeMapping(options.mode, env);
    await dependencies.makeDirectory(outputDirectory);
    let localTarget;
    try {
        const executedUrl = target.kind === 'url'
            ? target.url
            : (localTarget = await dependencies.startLocalTarget(target.directory)).url;
        const processResult = await dependencies.runProcess({
            command: process.execPath,
            args: [
                dependencies.cliBinPath,
                'scan',
                executedUrl,
                '--format',
                'json',
                '--output-dir',
                outputDirectory,
                '--browser',
                options.browser,
                '--severity-threshold',
                options.severityThreshold,
                '--timeout-ms',
                String(options.timeoutMs),
            ],
            cwd,
            env,
            timeoutMs: options.timeoutMs + PROCESS_GRACE_MS,
            maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
        });
        if (processResult.timedOut) {
            throw new AriadaExecutionError('E_ARIADA_TIMEOUT', 'Ariada CLI exceeded the wrapper timeout', 3, { timeoutMs: options.timeoutMs + PROCESS_GRACE_MS });
        }
        if (processResult.outputLimitExceeded) {
            throw new AriadaExecutionError('E_ARIADA_OUTPUT_LIMIT', 'Ariada CLI exceeded the subprocess output limit', 3, { maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES });
        }
        if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
            const error = parseAriadaError(processResult.stderr);
            throw new AriadaExecutionError(error.code, error.message, processResult.exitCode, error.details);
        }
        let scanJson;
        try {
            scanJson = await dependencies.readTextFile(ariadaReportFile);
        }
        catch (error) {
            throw new AriadaExecutionError('E_ARIADA_REPORT_MISSING', `Ariada did not write ${ariadaReportFile}`, 3, { ariadaReportFile }, { cause: error });
        }
        const scan = parseAriadaScanJson(scanJson);
        if (scan.exitCode !== processResult.exitCode) {
            throw new AriadaExecutionError('E_ARIADA_EXIT_MISMATCH', 'Ariada process and JSON exit codes disagree', 3, { processExitCode: processResult.exitCode, jsonExitCode: scan.exitCode });
        }
        const report = {
            schemaVersion: 1,
            integration: 'render-ariada',
            phase: options.phase,
            mode: options.mode,
            status: scan.exitCode === 0 ? 'clean' : 'violations',
            target,
            executedUrl,
            severityThreshold: options.severityThreshold,
            browser: options.browser,
            ariadaExitCode: scan.exitCode,
            wrapperExitCode: mapAriadaExitCode(scan.exitCode, exitCodeMapping),
            summary: scan.summary,
            ariadaReportFile,
            wrapperReportFile,
        } as const;
        await dependencies.writeTextFile(wrapperReportFile, `${JSON.stringify(report, null, 2)}\n`);
        return { report, scan };
    }
    finally {
        await localTarget?.close();
    }
}
