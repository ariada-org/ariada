#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/bin.js` and `dist/bin.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { parseExpoAriadaConfig, type AriadaBrowser, type AriadaSeverity, type ExpoAriadaConfig } from './config';
import { scanExpoWeb } from './scan';

const HELP = `Usage: expo-ariada scan [options]

Options:
  --config <path>                 JSON config file
  --project-root <path>           Expo project root (default: current directory)
  --url <http(s)://...>           Scan an already-served Expo web URL
  --export-dir <path>             Serve an Expo web export (default: dist)
  --output-dir <path>             Ariada artifact directory
  --browser <name>                chromium | firefox | webkit
  --severity-threshold <level>    minor | moderate | serious | critical
  --timeout-ms <integer>          Navigation timeout (1000..120000)
  --help                          Show this help
`;

async function loadConfig(path: string): Promise<ExpoAriadaConfig> {
    const text = await readFile(path, 'utf8');
    let value: unknown;
    try {
        value = JSON.parse(text);
    }
    catch (error) {
        throw new TypeError(`Config is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    return parseExpoAriadaConfig(value);
}

async function main(): Promise<void> {
    const { values, positionals } = parseArgs({
        args: process.argv.slice(2),
        strict: true,
        allowPositionals: true,
        options: {
            config: { type: 'string' },
            'project-root': { type: 'string' },
            url: { type: 'string' },
            'export-dir': { type: 'string' },
            'output-dir': { type: 'string' },
            browser: { type: 'string' },
            'severity-threshold': { type: 'string' },
            'timeout-ms': { type: 'string' },
            help: { type: 'boolean', short: 'h' },
        },
    });
    if (values.help) {
        console.log(HELP);
        return;
    }
    if (positionals.length !== 1 || positionals[0] !== 'scan') {
        throw new TypeError('Expected the scan command. Run expo-ariada --help.');
    }
    const cwd = process.cwd();
    const configPath = values.config ? resolve(cwd, values.config) : undefined;
    const merged: ExpoAriadaConfig = configPath ? await loadConfig(configPath) : {};
    if (values.url !== undefined) {
        delete merged.exportDir;
        merged.url = values.url;
    }
    if (values['export-dir'] !== undefined) {
        delete merged.url;
        merged.exportDir = values['export-dir'];
    }
    if (values['output-dir'] !== undefined)
        merged.outputDir = values['output-dir'];
    if (values.browser !== undefined)
        merged.browser = values.browser as AriadaBrowser;
    if (values['severity-threshold'] !== undefined) {
        merged.severityThreshold = values['severity-threshold'] as AriadaSeverity;
    }
    if (values['timeout-ms'] !== undefined) {
        merged.timeoutMs = Number(values['timeout-ms']);
    }
    const result = await scanExpoWeb({
        ...parseExpoAriadaConfig(merged),
        projectRoot: resolve(cwd, values['project-root'] ?? '.'),
    });
    console.log(JSON.stringify({
        scanId: result.envelope.scanId,
        url: result.envelope.url,
        findings: result.envelope.summary.total,
        byImpact: result.envelope.summary.byImpact,
        artifactPath: result.artifactPath,
        exitCode: result.envelope.exitCode,
    }, null, 2));
    process.exitCode = result.envelope.exitCode;
}

void main().catch((error) => {
    console.error(`expo-ariada: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
});
