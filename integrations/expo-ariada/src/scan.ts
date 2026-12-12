// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scan.js` and `dist/scan.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { isAbsolute, resolve } from 'node:path';

import { invokeAriadaCli, type AriadaExecutable, type AriadaInvocationResult } from './ariada';
import { normalizeExpoAriadaConfig, type ExpoAriadaConfig } from './config';
import type { ProcessRunner } from './process';
import { serveExpoWebExport, type StaticExportServer } from './server';
import { resolveScanTarget, type ResolvedScanTarget } from './target';

export interface ScanExpoWebOptions extends ExpoAriadaConfig {
    projectRoot?: string;
}

export interface ScanExpoWebDependencies {
    readonly runner?: ProcessRunner;
    readonly executable?: AriadaExecutable;
}

export interface ScanExpoWebResult extends AriadaInvocationResult {
    readonly target: ResolvedScanTarget;
    readonly targetUrl: string;
}

export async function scanExpoWeb(options: ScanExpoWebOptions = {}, dependencies: ScanExpoWebDependencies = {}): Promise<ScanExpoWebResult> {
    const { projectRoot: rawProjectRoot, ...configInput } = options;
    const projectRoot = resolve(rawProjectRoot ?? process.cwd());
    const config = normalizeExpoAriadaConfig(configInput);
    const target = await resolveScanTarget(config, projectRoot);
    const outputDir = isAbsolute(config.outputDir)
        ? resolve(config.outputDir)
        : resolve(projectRoot, config.outputDir);
    let server: StaticExportServer | undefined;
    try {
        const targetUrl = target.kind === 'url'
            ? target.url
            : (server = await serveExpoWebExport(target.directory)).url;
        const invocation = await invokeAriadaCli({
            targetUrl,
            outputDir,
            cwd: projectRoot,
            browser: config.browser,
            severityThreshold: config.severityThreshold,
            timeoutMs: config.timeoutMs,
            ...(dependencies.runner ? { runner: dependencies.runner } : {}),
            ...(dependencies.executable ? { executable: dependencies.executable } : {}),
        });
        return { ...invocation, target, targetUrl };
    }
    finally {
        await server?.close();
    }
}
