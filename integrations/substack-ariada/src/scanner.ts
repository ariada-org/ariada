// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner.js` and `dist/scanner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn } from 'node:child_process';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { isIP } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseCliScanV1 } from './artifact.js';
import {
    ARIADA_SEVERITIES,
    type AriadaBrowser,
    type AriadaCommand,
    type AriadaSeverity,
    type ProcessRequest,
    type ProcessRunner,
    type SubstackScanOptions,
    type SubstackScanResult,
    type SubstackTarget,
    type SubstackTargetKind
} from './contracts.js';

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 300_000;
const PROCESS_GRACE_MS = 15_000;
const MAX_PROCESS_OUTPUT_BYTES = 1024 * 1024;
const MAX_URL_LENGTH = 4096;
const RESERVED_HOST_SUFFIXES = [
    '.example',
    '.internal',
    '.invalid',
    '.local',
    '.localhost',
    '.test'
] as const;
export class SubstackUrlError extends Error {
    override readonly name = 'SubstackUrlError';
}
export class AriadaInvocationError extends Error {
    override readonly name = 'AriadaInvocationError';
}
function classifyPath(pathname: string): SubstackTargetKind {
    if (pathname === '/')
        return 'publication';
    if (/^\/p\/[^/]+(?:\/.*)?$/u.test(pathname))
        return 'post';
    if (pathname === '/archive' || pathname.startsWith('/archive/')) {
        return 'archive';
    }
    throw new SubstackUrlError('URL must target a publication home, /p/<post>, or /archive page.');
}
function isStandardSubstackHost(hostname: string): boolean {
    if (!hostname.endsWith('.substack.com'))
        return false;
    const publication = hostname.slice(0, -'.substack.com'.length);
    return publication.length > 0 && publication !== 'www';
}
function assertPublicHostname(hostname: string): void {
    const unwrapped = hostname.replace(/^\[|\]$/gu, '');
    if (isIP(unwrapped) !== 0) {
        throw new SubstackUrlError('IP-literal scan targets are not allowed.');
    }
    if (hostname === 'localhost' ||
        RESERVED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
        throw new SubstackUrlError('Local, reserved, and internal scan targets are not allowed.');
    }
}
export function parseSubstackTarget(input: string, options: Pick<SubstackScanOptions, 'allowCustomDomain'> = {}): SubstackTarget {
    if (input.length === 0 || input.length > MAX_URL_LENGTH) {
        throw new SubstackUrlError(`URL must contain between 1 and ${MAX_URL_LENGTH} characters.`);
    }
    let parsed: URL;
    try {
        parsed = new URL(input);
    }
    catch (error) {
        throw new SubstackUrlError('URL is not parseable.', { cause: error });
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new SubstackUrlError('URL must use http or https.');
    }
    if (parsed.username.length > 0 || parsed.password.length > 0) {
        throw new SubstackUrlError('URL credentials are not allowed.');
    }
    const hostname = parsed.hostname.toLowerCase();
    assertPublicHostname(hostname);
    const standardHost = isStandardSubstackHost(hostname);
    if (!standardHost && options.allowCustomDomain !== true) {
        throw new SubstackUrlError('Custom Substack domains require allowCustomDomain=true or --allow-custom-domain.');
    }
    return {
        url: parsed.href,
        hostname,
        kind: classifyPath(parsed.pathname),
        customDomain: !standardHost
    };
}
export const spawnProcess: ProcessRunner = (request) => new Promise((resolveProcess, rejectProcess) => {
    const child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        env: process.env,
        shell: request.shell,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true
    });
    let stdout = '';
    let stderr = '';
    let outputBytes = 0;
    let timedOut = false;
    let outputExceeded = false;
    let settled = false;
    const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
    }, request.timeoutMs);
    const settleError = (error: Error) => {
        if (settled)
            return;
        settled = true;
        clearTimeout(timer);
        rejectProcess(error);
    };
    const append = (channel: 'stdout' | 'stderr', chunk: string) => {
        outputBytes += Buffer.byteLength(chunk, 'utf8');
        if (outputBytes > request.maxOutputBytes) {
            outputExceeded = true;
            child.kill('SIGKILL');
            return;
        }
        if (channel === 'stdout')
            stdout += chunk;
        else
            stderr += chunk;
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => append('stdout', chunk));
    child.stderr.on('data', (chunk) => append('stderr', chunk));
    child.once('error', (error) => {
        settleError(new AriadaInvocationError(`Unable to start Ariada: ${error.message}`, { cause: error }));
    });
    child.once('close', (exitCode, signal) => {
        if (settled)
            return;
        if (timedOut) {
            settleError(new AriadaInvocationError(`Ariada process exceeded ${request.timeoutMs} ms.`));
            return;
        }
        if (outputExceeded) {
            settleError(new AriadaInvocationError(`Ariada process output exceeded ${request.maxOutputBytes} bytes.`));
            return;
        }
        settled = true;
        clearTimeout(timer);
        resolveProcess({ exitCode, signal, stdout, stderr });
    });
});
export function resolveInstalledAriadaCommand(): AriadaCommand {
    const libraryEntry = fileURLToPath(import.meta.resolve('@ariada-org/cli'));
    return {
        executable: process.execPath,
        prefixArgs: [resolve(dirname(libraryEntry), 'bin.js')]
    };
}
function requireBrowser(value: string): AriadaBrowser {
    if (value !== 'chromium' && value !== 'firefox' && value !== 'webkit') {
        throw new AriadaInvocationError(`Unsupported browser: ${String(value)}.`);
    }
    return value;
}
function requireSeverity(value: string): AriadaSeverity {
    if (!ARIADA_SEVERITIES.some((severity) => severity === value)) {
        throw new AriadaInvocationError(`Unsupported severity threshold: ${String(value)}.`);
    }
    return value as AriadaSeverity;
}
function requireTimeout(value: number): number {
    if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_TIMEOUT_MS) {
        throw new AriadaInvocationError(`timeoutMs must be an integer between 1 and ${MAX_TIMEOUT_MS}.`);
    }
    return value;
}
export interface ScannerDependencies {
    readonly command?: AriadaCommand;
    readonly runner?: ProcessRunner;
    readonly ensureDirectory?: (path: string) => Promise<void>;
    readonly removeFile?: (path: string) => Promise<void>;
    readonly readTextFile?: (path: string) => Promise<string>;
    readonly cwd?: string;
}
export async function scanSubstackUrl(url: string, options: SubstackScanOptions = {}, dependencies: ScannerDependencies = {}): Promise<SubstackScanResult> {
    const target = parseSubstackTarget(url, options);
    const browser = requireBrowser(options.browser ?? 'chromium');
    const severityThreshold = requireSeverity(options.severityThreshold ?? 'moderate');
    const timeoutMs = requireTimeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const cwd = dependencies.cwd ?? process.cwd();
    const outputDirectory = resolve(cwd, options.outputDirectory ?? 'ariada-substack-output');
    const artifactPath = join(outputDirectory, 'scan.json');
    const ensureDirectory = dependencies.ensureDirectory ??
        ((path) => mkdir(path, { recursive: true }).then(() => undefined));
    const removeFile = dependencies.removeFile ??
        ((path) => rm(path, { force: true }).then(() => undefined));
    const readTextFile = dependencies.readTextFile ?? ((path) => readFile(path, 'utf8'));
    const command = dependencies.command ?? resolveInstalledAriadaCommand();
    const runner = dependencies.runner ?? spawnProcess;
    await ensureDirectory(outputDirectory);
    await removeFile(artifactPath);
    const request: ProcessRequest = {
        command: command.executable,
        args: [
            ...command.prefixArgs,
            'scan',
            target.url,
            '--format',
            'json',
            '--output-dir',
            outputDirectory,
            '--browser',
            browser,
            '--severity-threshold',
            severityThreshold,
            '--timeout-ms',
            String(timeoutMs)
        ],
        cwd,
        shell: false,
        timeoutMs: timeoutMs + PROCESS_GRACE_MS,
        maxOutputBytes: MAX_PROCESS_OUTPUT_BYTES
    };
    const processResult = await runner(request);
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
        const termination = processResult.exitCode === null
            ? `signal ${processResult.signal ?? 'unknown'}`
            : `exit ${processResult.exitCode}`;
        const diagnostic = processResult.stderr.trim() ||
            processResult.stdout.trim() ||
            'no diagnostic';
        throw new AriadaInvocationError(`Ariada scan failed (${termination}): ${diagnostic}`);
    }
    let artifactText: string;
    try {
        artifactText = await readTextFile(artifactPath);
    }
    catch (error) {
        throw new AriadaInvocationError(`Ariada did not produce readable scan.json: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    const parsed = parseCliScanV1(artifactText, target.url);
    if (parsed.artifact.exitCode !== processResult.exitCode) {
        throw new AriadaInvocationError('Ariada process exit code does not match scan.json exitCode.');
    }
    return {
        ...parsed,
        target,
        artifactPath,
        stdout: processResult.stdout,
        stderr: processResult.stderr
    };
}
