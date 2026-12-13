// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/audit.js` and `dist/audit.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

import { scanPageWithAriada } from './ariada.js';
import type { PageScanner, PageScanReport, PwaAuditOptions, PwaAuditReport } from './contracts.js';
import { auditManifestFile } from './manifest.js';

export const REPORT_FILE_NAME = 'pwa-audit-report.json';

export interface AuditDependencies {
    readonly readTextFile: (path: string) => Promise<string>;
    readonly writeTextFile: (path: string, content: string) => Promise<void>;
    readonly ensureDirectory: (path: string) => Promise<void>;
    readonly scanPage: PageScanner;
}

const defaultDependencies: AuditDependencies = {
    readTextFile: (path: string) => readFile(path, 'utf8'),
    writeTextFile: (path: string, content: string) => writeFile(path, content, 'utf8'),
    ensureDirectory: (path: string) => mkdir(path, { recursive: true }).then(() => undefined),
    scanPage: (request) => scanPageWithAriada(request)
};

function validateOptions(options: PwaAuditOptions): void {
    if (basename(options.manifestPath) !== 'manifest.webmanifest') {
        throw new TypeError('manifestPath must name manifest.webmanifest.');
    }
    const rendered = new URL(options.renderedShellUrl);
    const offline = new URL(options.offlineFallbackUrl);
    for (const [key, url] of [
        ['renderedShellUrl', rendered],
        ['offlineFallbackUrl', offline]
    ] as [string, URL][]) {
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            throw new TypeError(`${key} must use http or https.`);
        }
    }
    if (rendered.href === offline.href) {
        throw new TypeError('renderedShellUrl and offlineFallbackUrl must be different.');
    }
    if (options.mode !== 'gate' && options.mode !== 'report') {
        throw new TypeError('mode must be gate or report.');
    }
    if (options.requiredIconSizes.length === 0) {
        throw new TypeError('requiredIconSizes must not be empty.');
    }
    if (!Number.isSafeInteger(options.timeoutMs) ||
        options.timeoutMs < 1 ||
        options.timeoutMs > 120_000) {
        throw new TypeError('timeoutMs must be from 1 through 120000.');
    }
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

export async function runPwaAudit(options: PwaAuditOptions, overrides: Partial<AuditDependencies> = {}): Promise<PwaAuditReport> {
    validateOptions(options);
    const dependencies = { ...defaultDependencies, ...overrides };
    const outputDirectory = resolve(options.outputDirectory);
    await dependencies.ensureDirectory(outputDirectory);
    const manifest = await auditManifestFile(options.manifestPath, options.requiredIconSizes, dependencies.readTextFile);
    const targets = [
        {
            target: 'rendered-shell',
            url: new URL(options.renderedShellUrl).href,
            directoryName: 'rendered-shell'
        },
        {
            target: 'offline-fallback',
            url: new URL(options.offlineFallbackUrl).href,
            directoryName: 'offline-fallback'
        }
    ] as const;
    const scans: PageScanReport[] = [];
    for (const target of targets) {
        const artifactPath = `ariada/${target.directoryName}/scan.json`;
        const request = {
            target: target.target,
            url: target.url,
            outputDirectory: join(outputDirectory, 'ariada', target.directoryName),
            browser: options.browser,
            severityThreshold: options.severityThreshold,
            timeoutMs: options.timeoutMs
        };
        try {
            const result = await dependencies.scanPage(request);
            scans.push({
                target: target.target,
                url: target.url,
                status: 'completed',
                artifactPath,
                cliExitCode: result.artifact.exitCode,
                cliPolicyFailed: result.artifact.exitCode === 1,
                policyFailed: result.findings.length > 0,
                findingCount: result.findings.length,
                findings: result.findings,
                artifact: result.artifact.raw
            });
        }
        catch (error) {
            scans.push({
                target: target.target,
                url: target.url,
                status: 'error',
                artifactPath,
                cliExitCode: null,
                cliPolicyFailed: null,
                policyFailed: null,
                findingCount: null,
                findings: [],
                artifact: null,
                error: errorMessage(error)
            });
        }
    }
    const infrastructureErrorCount = scans.filter((scan) => scan.status === 'error').length;
    const manifestFindingCount = manifest.findings.length;
    const domFindingCount = scans.reduce((total, scan) => total + (scan.findingCount ?? 0), 0);
    const failedScanCount = scans.filter((scan) => scan.policyFailed === true).length;
    const conclusion = infrastructureErrorCount > 0
        ? 'error'
        : manifestFindingCount > 0 || failedScanCount > 0
            ? 'failed'
            : 'passed';
    const report: PwaAuditReport = {
        schemaVersion: '1.0',
        mode: options.mode,
        conclusion,
        manifest,
        scans,
        summary: {
            manifestFindingCount,
            domFindingCount,
            failedScanCount,
            infrastructureErrorCount
        }
    };
    await dependencies.writeTextFile(join(outputDirectory, REPORT_FILE_NAME), `${JSON.stringify(report, null, 2)}\n`);
    return report;
}

export function exitCodeForReport(report: PwaAuditReport): 0 | 1 | 2 {
    if (report.conclusion === 'error')
        return 2;
    if (report.mode === 'gate' && report.conclusion === 'failed')
        return 1;
    return 0;
}
