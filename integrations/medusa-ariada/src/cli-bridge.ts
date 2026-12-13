// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/cli-bridge.js` and `dist/src/cli-bridge.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { parseAriadaReport } from './parser.js';
import type { AriadaSummary, MedusaAriadaConfig, ScanResult } from './types.js';

export interface Command {
    command: string;
    args: string[];
}

export type Runner = (command: Command) => Promise<number>;

export function buildScanCommand(config: MedusaAriadaConfig): Command {
    const command = config.cliBin ?? process.env.ARIADA_CLI_BIN ?? 'npx';
    const prefix = config.cliBin || process.env.ARIADA_CLI_BIN ? [] : ['--yes', '@ariada-org/cli'];
    const targets = Object.values(config.pages).filter((url) => Boolean(url)) as string[];
    if (!targets.length)
        throw new Error('At least one Medusa storefront page URL is required');
    const outputDir = resolve(config.outputDir ?? 'ariada-output');
    const reportFile = resolve(config.reportFile ?? `${outputDir}/medusa-report.json`);
    return { command, args: [...prefix, 'scan', ...targets, '--format', 'json', '--output-dir', outputDir, '--out', reportFile, '--severity-threshold', config.severityThreshold ?? 'serious', '--domains', config.domains ?? 'accessibility'] };
}

export async function scanStorefront(config: MedusaAriadaConfig, runner: Runner = runCommand): Promise<ScanResult> {
    const built = buildScanCommand(config);
    const outputDir = resolve(config.outputDir ?? 'ariada-output');
    const reportPath = resolve(config.reportFile ?? `${outputDir}/medusa-report.json`);
    const exitCode = await runner(built);
    const payload = JSON.parse(await readFile(reportPath, 'utf8'));
    const summary = parseAriadaReport(payload, config.pages, config.severityThreshold);
    return { ...summary, command: [built.command, ...built.args], exitCode, reportPath };
}

function runCommand({ command, args }: Command): Promise<number> {
    return new Promise((resolveExit, reject) => {
        const child = spawn(command, args, { stdio: 'inherit' });
        child.once('error', reject);
        child.once('close', (code) => resolveExit(code ?? 2));
    });
}

export async function prepareOutputDir(config: MedusaAriadaConfig): Promise<void> {
    await mkdir(resolve(config.outputDir ?? 'ariada-output'), { recursive: true });
}

export type { AriadaSummary };
