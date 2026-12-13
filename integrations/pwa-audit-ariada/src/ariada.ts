// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/ariada.js` and `dist/ariada.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ARIADA_SCAN_SCHEMA, type AriadaCommand, type AriadaFinding, type AriadaScanRequest, type AriadaScanResult, type AriadaSeverity, type ProcessRunner, type ValidatedAriadaArtifact } from './contracts.js';

const SEVERITIES = [
    'critical',
    'serious',
    'moderate',
    'minor'
] as const;

export class AriadaInvocationError extends Error {
    readonly name = 'AriadaInvocationError';
}

export class AriadaArtifactError extends Error {
    readonly name = 'AriadaArtifactError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function compareText(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}

function isSeverity(value: unknown): value is AriadaSeverity {
    return (value === 'minor' ||
        value === 'moderate' ||
        value === 'serious' ||
        value === 'critical');
}

function requireCount(value: unknown, path: string): number {
    if (!Number.isSafeInteger(value) || (value as number) < 0) {
        throw new AriadaArtifactError(`${path} must be a non-negative integer.`);
    }
    return value as number;
}

export const spawnProcess: ProcessRunner = (request) => new Promise((resolveProcess, rejectProcess) => {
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
    child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
    });
    child.once('error', (error) => {
        rejectProcess(new AriadaInvocationError(`Unable to start Ariada: ${error.message}`, { cause: error }));
    });
    child.once('close', (exitCode, signal) => {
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

function groupedFindings(report: Record<string, unknown>): [string, unknown][] {
    const source = report.findings;
    return Array.isArray(source)
        ? [['default', source] as [string, unknown]]
        : isRecord(source)
            ? Object.entries(source).sort(([left], [right]) => compareText(left, right))
            : (() => {
                throw new AriadaArtifactError('Ariada artifact report.findings must be an array or object of arrays.');
            })();
}

function selectorOf(entry: Record<string, unknown>, path: string): string | undefined {
    if (!('element' in entry)) {
        return undefined;
    }
    const element = entry.element;
    if (!isRecord(element)) {
        throw new AriadaArtifactError(`${path}.element must be an object.`);
    }
    if (!('selector' in element)) {
        return undefined;
    }
    if (!isNonEmptyString(element.selector)) {
        throw new AriadaArtifactError(`${path}.element.selector must be a non-empty string.`);
    }
    return element.selector;
}

function normaliseFinding(entry: unknown, group: string, path: string): AriadaFinding {
    if (!isRecord(entry)) {
        throw new AriadaArtifactError(`${path} must be an object.`);
    }
    if (!isNonEmptyString(entry.ruleId)) {
        throw new AriadaArtifactError(`${path}.ruleId must be a non-empty string.`);
    }
    if (!isSeverity(entry.severity)) {
        throw new AriadaArtifactError(`${path}.severity is not a supported Ariada severity.`);
    }
    if (!isNonEmptyString(entry.message)) {
        throw new AriadaArtifactError(`${path}.message must be a non-empty string.`);
    }
    const selector = selectorOf(entry, path);
    return {
        group,
        ruleId: entry.ruleId as string,
        severity: entry.severity as AriadaSeverity,
        message: entry.message as string,
        ...(selector === undefined ? {} : { selector })
    };
}

function compareFindings(left: AriadaFinding, right: AriadaFinding): number {
    return compareText(left.group, right.group) ||
        compareText(left.ruleId, right.ruleId) ||
        compareText(left.severity, right.severity) ||
        compareText(left.message, right.message) ||
        compareText(left.selector ?? '', right.selector ?? '');
}

function normaliseFindings(report: Record<string, unknown>): AriadaFinding[] {
    const findings: AriadaFinding[] = [];
    for (const [group, entries] of groupedFindings(report)) {
        if (!Array.isArray(entries)) {
            throw new AriadaArtifactError(`Ariada artifact finding group ${group} must be an array.`);
        }
        for (const [index, entry] of entries.entries()) {
            findings.push(normaliseFinding(entry, group, `report.findings.${group}[${index}]`));
        }
    }
    return findings.sort(compareFindings);
}

export function validateAriadaArtifact(value: unknown, expectedUrl: string): {
    artifact: ValidatedAriadaArtifact;
    findings: readonly AriadaFinding[];
} {
    if (!isRecord(value)) {
        throw new AriadaArtifactError('Ariada scan artifact must be a JSON object.');
    }
    if (value.$schema !== ARIADA_SCAN_SCHEMA) {
        throw new AriadaArtifactError(`Ariada scan artifact must use ${ARIADA_SCAN_SCHEMA}.`);
    }
    if (value.url !== expectedUrl) {
        throw new AriadaArtifactError('Ariada scan artifact URL does not match the requested URL.');
    }
    if (value.exitCode !== 0 && value.exitCode !== 1) {
        throw new AriadaArtifactError('Ariada scan artifact exitCode must be 0 or 1.');
    }
    if (!isRecord(value.summary)) {
        throw new AriadaArtifactError('Ariada scan artifact summary must be an object.');
    }
    if (!isRecord(value.summary.byImpact)) {
        throw new AriadaArtifactError('Ariada scan artifact summary.byImpact must be an object.');
    }
    if (!isRecord(value.report)) {
        throw new AriadaArtifactError('Ariada scan artifact report must be an object.');
    }
    if ('url' in value.report && value.report.url !== expectedUrl) {
        throw new AriadaArtifactError('Ariada report URL does not match the requested URL.');
    }
    const findings = normaliseFindings(value.report as Record<string, unknown>);
    const total = requireCount(value.summary.total, 'summary.total');
    if (total !== findings.length) {
        throw new AriadaArtifactError('Ariada summary.total does not match the validated finding count.');
    }
    const actualByImpact: Record<AriadaSeverity, number> = {
        critical: 0,
        serious: 0,
        moderate: 0,
        minor: 0
    };
    for (const item of findings)
        actualByImpact[item.severity] += 1;
    for (const severity of SEVERITIES) {
        const declared = requireCount(value.summary.byImpact[severity], `summary.byImpact.${severity}`);
        if (declared !== actualByImpact[severity]) {
            throw new AriadaArtifactError(`Ariada summary.byImpact.${severity} does not match validated findings.`);
        }
    }
    return {
        artifact: {
            schema: ARIADA_SCAN_SCHEMA,
            url: expectedUrl,
            exitCode: value.exitCode as 0 | 1,
            total,
            byImpact: actualByImpact,
            report: value.report as Readonly<Record<string, unknown>>,
            raw: value as Readonly<Record<string, unknown>>
        },
        findings
    };
}

export interface AriadaScannerDependencies {
    readonly command?: AriadaCommand;
    readonly runner?: ProcessRunner;
    readonly readTextFile?: (path: string) => Promise<string>;
    readonly ensureDirectory?: (path: string) => Promise<void>;
    readonly cwd?: string;
}

export async function scanPageWithAriada(request: AriadaScanRequest, dependencies: AriadaScannerDependencies = {}): Promise<AriadaScanResult> {
    const command = dependencies.command ?? resolveInstalledAriadaCommand();
    const runner = dependencies.runner ?? spawnProcess;
    const readTextFile = dependencies.readTextFile ?? ((path: string) => readFile(path, 'utf8'));
    const ensureDirectory = dependencies.ensureDirectory ??
        ((path: string) => mkdir(path, { recursive: true }).then(() => undefined));
    await ensureDirectory(request.outputDirectory);
    const processResult = await runner({
        command: command.executable,
        args: [
            ...command.prefixArgs,
            'scan',
            request.url,
            '--format',
            'json',
            '--output-dir',
            request.outputDirectory,
            '--browser',
            request.browser,
            '--severity-threshold',
            request.severityThreshold,
            '--timeout-ms',
            String(request.timeoutMs)
        ],
        cwd: dependencies.cwd ?? process.cwd()
    });
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
        const termination = processResult.exitCode === null
            ? `signal ${processResult.signal ?? 'unknown'}`
            : `exit ${processResult.exitCode}`;
        const detail = processResult.stderr.trim() ||
            processResult.stdout.trim() ||
            'no diagnostic';
        throw new AriadaInvocationError(`Ariada scan failed for ${request.target} (${termination}): ${detail}`);
    }
    const artifactPath = join(request.outputDirectory, 'scan.json');
    let parsed: unknown;
    try {
        parsed = JSON.parse(await readTextFile(artifactPath));
    }
    catch (error) {
        throw new AriadaArtifactError(`Ariada did not produce a readable scan.json: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
    const validated = validateAriadaArtifact(parsed, request.url);
    if (validated.artifact.exitCode !== processResult.exitCode) {
        throw new AriadaArtifactError('Ariada subprocess exit code does not match scan.json exitCode.');
    }
    return validated;
}
