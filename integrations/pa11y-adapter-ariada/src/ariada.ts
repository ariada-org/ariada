// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada.js` and `dist/ariada.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

import type { AriadaCommand, PageResult, ScanJob, SubprocessRunner } from './contracts.js';
import { translateAriadaEnvelope } from './translate.js';
export class AriadaInvocationError extends Error {
    override readonly name = 'AriadaInvocationError';
}
export const spawnSubprocess: SubprocessRunner = (request) => new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        env: process.env,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
        stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
        stderr += chunk;
    });
    child.once('error', (error) => {
        rejectProcess(new AriadaInvocationError(`Unable to start Ariada command ${request.command}: ${error.message}`, { cause: error }));
    });
    child.once('close', (exitCode, signal) => {
        resolveProcess({ exitCode, signal, stdout, stderr });
    });
});
export function resolveInstalledAriadaCommand(): AriadaCommand {
    const require = createRequire(import.meta.url);
    const libraryEntry = require.resolve('@ariada-org/cli');
    return {
        executable: process.execPath,
        prefixArgs: [resolve(dirname(libraryEntry), 'bin.js')]
    };
}
export interface AriadaInvocationOptions {
    cwd: string;
    command?: AriadaCommand;
    subprocessRunner?: SubprocessRunner;
    temporaryDirectoryRoot?: string;
}
export async function invokeAriada(job: ScanJob, options: AriadaInvocationOptions): Promise<PageResult> {
    const command = options.command ?? resolveInstalledAriadaCommand();
    const runner = options.subprocessRunner ?? spawnSubprocess;
    const temporaryRoot = options.temporaryDirectoryRoot ?? tmpdir();
    const outputDirectory = await mkdtemp(join(temporaryRoot, '.pa11y-ariada-'));
    try {
        const args = [
            ...command.prefixArgs,
            'scan',
            job.url,
            '--format',
            'json',
            '--output-dir',
            outputDirectory,
            '--browser',
            job.scan.browser,
            '--severity-threshold',
            job.scan.severityThreshold,
            '--timeout-ms',
            String(job.scan.timeoutMs)
        ];
        const result = await runner({
            command: command.executable,
            args,
            cwd: options.cwd
        });
        if (result.exitCode !== 0 && result.exitCode !== 1) {
            const exitDescription = result.exitCode === null
                ? `signal ${result.signal ?? 'unknown'}`
                : `exit ${result.exitCode}`;
            const detail = result.stderr.trim() || result.stdout.trim() || 'no diagnostic';
            throw new AriadaInvocationError(`Ariada scan failed for ${job.url} (${exitDescription}): ${detail}`);
        }
        const artifactPath = join(outputDirectory, 'scan.json');
        let artifact: unknown;
        try {
            artifact = JSON.parse(await readFile(artifactPath, 'utf8'));
        }
        catch (error) {
            throw new AriadaInvocationError(`Ariada did not produce a valid ${artifactPath}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
        }
        return translateAriadaEnvelope(artifact, job.url);
    }
    finally {
        await rm(outputDirectory, { recursive: true, force: true });
    }
}
