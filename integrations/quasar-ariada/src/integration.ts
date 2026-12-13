// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/integration.js` and `dist/integration.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { mkdir, open, realpath, rm, type FileHandle } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadQuasarAriadaConfig } from './config.js';
import { AriadaGateError, AriadaInvocationError, QuasarAriadaError } from './errors.js';
import { parseAriadaReportJson } from './report.js';
import { createProcessRunner } from './runner.js';
import { serveQuasarTarget, type ServedTarget } from './server.js';
import { isPathInside, resolveProjectRoot, resolveQuasarTarget } from './target.js';
import type { AriadaCliLocator, AriadaCliReport, AriadaInvocation, QuasarAriadaConfig, QuasarAriadaOptions, QuasarAriadaResult } from './types.js';

const MAX_REPORT_BYTES = 50_000_000;
export async function runQuasarAriada(options: QuasarAriadaOptions = {}): Promise<QuasarAriadaResult> {
    const projectRoot = await resolveProjectRoot(options.projectRoot);
    const fileConfig = await loadQuasarAriadaConfig(projectRoot, options.configFile);
    const effective = mergeConfig(fileConfig, options);
    const target = await resolveQuasarTarget({
        projectRoot,
        ...(effective.url === undefined ? {} : { url: effective.url }),
        ...(effective.outputDir === undefined ? {} : { outputDir: effective.outputDir }),
        ...(effective.quasarMode === undefined ? {} : { quasarMode: effective.quasarMode }),
    });
    const reportDir = await prepareReportDir(projectRoot, effective.reportDir, target.kind === 'url' ? undefined : target.outputDir);
    const reportPath = resolve(reportDir, 'scan.json');
    await rm(reportPath, { force: true });
    let served: ServedTarget | undefined;
    try {
        if (target.kind !== 'url')
            served = await serveQuasarTarget(target);
        const url = target.kind === 'url' ? target.url : served!.url;
        const invocation = await buildInvocation(url, reportDir, projectRoot, effective, options.cli);
        const result = await (options.runner ?? createProcessRunner())(invocation);
        if (result.exitCode !== 0 && result.exitCode !== 1) {
            throw new AriadaInvocationError(`Ariada CLI failed with exit code ${result.exitCode}`, result);
        }
        const report = await readStrictReport(reportPath, url);
        if (report.exitCode !== result.exitCode) {
            throw new QuasarAriadaError('E_REPORT', 'scan.json exitCode does not match the CLI process exit code');
        }
        const mode = effective.mode ?? 'gate';
        const integrationResult: QuasarAriadaResult = {
            mode,
            passed: result.exitCode === 0,
            findingCount: report.summary.total,
            url,
            ...(target.kind === 'url' ? {} : { outputDir: target.outputDir }),
            reportDir,
            reportPath,
            cliExitCode: result.exitCode,
            stdout: result.stdout,
            stderr: result.stderr,
            report,
            invocation,
        };
        if (mode === 'gate' && result.exitCode === 1)
            throw new AriadaGateError(integrationResult);
        return integrationResult;
    }
    finally {
        await served?.close();
    }
}
async function prepareReportDir(projectRoot: string, configured: string | undefined, outputDir: string | undefined): Promise<string> {
    const candidate = resolve(projectRoot, configured ?? '.ariada/quasar');
    if (!isPathInside(projectRoot, candidate)) {
        throw new QuasarAriadaError('E_CONFIG', 'reportDir must remain inside projectRoot');
    }
    if (outputDir !== undefined && (isPathInside(outputDir, candidate) || isPathInside(candidate, outputDir))) {
        throw new QuasarAriadaError('E_CONFIG', 'reportDir and served outputDir must not overlap');
    }
    await mkdir(candidate, { recursive: true });
    const canonical = await realpath(candidate);
    if (!isPathInside(projectRoot, canonical)) {
        throw new QuasarAriadaError('E_CONFIG', 'reportDir resolves outside projectRoot');
    }
    if (outputDir !== undefined && (isPathInside(outputDir, canonical) || isPathInside(canonical, outputDir))) {
        throw new QuasarAriadaError('E_CONFIG', 'reportDir resolves into served outputDir');
    }
    return canonical;
}
async function buildInvocation(url: string, reportDir: string, projectRoot: string, config: QuasarAriadaConfig, configuredCli: AriadaCliLocator | undefined): Promise<AriadaInvocation> {
    const cli = configuredCli ?? (await resolveInstalledCli());
    const timeoutMs = config.timeoutMs ?? 30_000;
    return {
        command: cli.command,
        args: [
            ...(cli.prefixArgs ?? []),
            'scan',
            url,
            '--output-dir',
            reportDir,
            '--format',
            'json',
            '--browser',
            config.browser ?? 'chromium',
            '--severity-threshold',
            config.severityThreshold ?? 'moderate',
            '--timeout-ms',
            String(timeoutMs),
        ],
        cwd: projectRoot,
        timeoutMs: timeoutMs + 15_000,
    };
}
async function resolveInstalledCli(): Promise<AriadaCliLocator> {
    try {
        const moduleUrl = import.meta.resolve('@ariada-org/cli');
        const entryPath = fileURLToPath(moduleUrl);
        return { command: process.execPath, prefixArgs: [resolve(dirname(entryPath), 'bin.js')] };
    }
    catch (error) {
        throw new AriadaInvocationError('Unable to resolve @ariada-org/cli; install a compatible peer', {}, { cause: error });
    }
}
// One open, and both questions asked of the handle: the kind and size checks
// and the bytes must come from the same opened file, not from a `stat` of the
// path followed by a `readFile` of the path again. The open follows symlinks,
// as the `stat` it replaces did. (Recorded divergence from dist/, whose
// recovered form asked the path twice; see the release registry.)
async function readStrictReport(path: string, expectedUrl: string | undefined): Promise<AriadaCliReport> {
    let handle: FileHandle;
    try {
        handle = await open(path, 'r');
    }
    catch {
        throw new QuasarAriadaError('E_REPORT', `Ariada CLI did not write ${path}`);
    }
    try {
        const metadata = await handle.stat();
        if (!metadata.isFile()) {
            throw new QuasarAriadaError('E_REPORT', `Ariada CLI did not write ${path}`);
        }
        if (metadata.size > MAX_REPORT_BYTES)
            throw new QuasarAriadaError('E_REPORT', 'scan.json exceeds the 50 MB limit');
        return parseAriadaReportJson(await handle.readFile('utf8'), expectedUrl);
    }
    finally {
        await handle.close();
    }
}
function mergeConfig(fileConfig: QuasarAriadaConfig, options: QuasarAriadaOptions): QuasarAriadaConfig {
    const overrides: QuasarAriadaConfig = {};
    for (const key of [
        'url',
        'outputDir',
        'quasarMode',
        'reportDir',
        'mode',
        'severityThreshold',
        'browser',
        'timeoutMs',
    ] as const) {
        const value = options[key];
        if (value !== undefined)
            Object.assign(overrides, { [key]: value instanceof URL ? value.href : value });
    }
    return { ...fileConfig, ...overrides };
}