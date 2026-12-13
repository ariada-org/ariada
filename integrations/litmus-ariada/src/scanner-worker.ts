#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner-worker.js` and `dist/scanner-worker.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

const BROWSERS = new Set(['chromium', 'firefox', 'webkit']);
const SEVERITY_VALUES = new Set(['critical', 'serious', 'moderate', 'minor']);
const CHANNELS = new Set([
    'chrome',
    'chrome-beta',
    'chrome-dev',
    'chrome-canary',
    'msedge',
    'msedge-beta',
    'msedge-dev',
    'msedge-canary',
]);

function positiveInteger(value: string, name: string): number {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0)
        throw new Error(`${name} must be a positive integer`);
    return parsed;
}

function assertLoopbackTarget(value: string): void {
    const url = new URL(value);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username !== '' || url.password !== '') {
        throw new Error('Raw-email worker accepts only uncredentialed 127.0.0.1 HTTP targets');
    }
    if (!/^\/[0-9a-f]{48}\/email\.html$/.test(url.pathname)) {
        throw new Error('Raw-email worker target path is invalid');
    }
}

async function useInstalledBrowserChannel(browser: string, rawChannel: string | undefined): Promise<void> {
    if (rawChannel === undefined || rawChannel.length === 0)
        return;
    if (browser !== 'chromium')
        throw new Error('A browser channel may be used only with chromium');
    if (!CHANNELS.has(rawChannel))
        throw new Error(`Unsupported browser channel: ${rawChannel}`);
    const playwright = (await import('playwright'));
    const originalLaunch = playwright.chromium.launch.bind(playwright.chromium);
    playwright.chromium.launch = async (options = {}) => await originalLaunch({ ...options, channel: rawChannel });
}

export async function runScannerWorker(args: readonly string[]): Promise<number> {
    if (args.length === 1 && args[0] === '--help') {
        process.stdout.write('usage: scanner-worker <loopback-url> <output-dir> <browser> <severity> <timeout-ms>\n');
        return 0;
    }
    if (args.length !== 5)
        throw new Error('Scanner worker expects five arguments');
    const [targetUrl, outputDirectory, rawBrowser, rawSeverity, rawTimeout] = args;
    if (targetUrl === undefined || outputDirectory === undefined || rawBrowser === undefined || rawSeverity === undefined || rawTimeout === undefined) {
        throw new Error('Scanner worker arguments are incomplete');
    }
    assertLoopbackTarget(targetUrl);
    if (!BROWSERS.has(rawBrowser))
        throw new Error(`Unsupported browser: ${rawBrowser}`);
    if (!SEVERITY_VALUES.has(rawSeverity))
        throw new Error(`Unsupported severity: ${rawSeverity}`);
    const browser = rawBrowser as 'chromium' | 'firefox' | 'webkit';
    await useInstalledBrowserChannel(browser, process.env['LITMUS_ARIADA_BROWSER_CHANNEL']);
    const cli = (await import('@ariada-org/cli'));
    const core = (await import('@ariada-org/core-playwright'));
    if (typeof cli.runScan !== 'function')
        throw new Error('@ariada-org/cli does not export runScan');
    if (typeof core.scan !== 'function')
        throw new Error('@ariada-org/core-playwright does not export scan');
    return await cli.runScan(targetUrl, {
        outputDir: outputDirectory,
        browser,
        format: 'json',
        severityThreshold: rawSeverity as 'critical' | 'serious' | 'moderate' | 'minor',
        timeoutMs: positiveInteger(rawTimeout, 'timeoutMs'),
    }, process.stdout, process.stderr, async (url, options) => await core.scan(url, { ...options, allowPrivate: true }));
}

try {
    process.exitCode = await runScannerWorker(process.argv.slice(2));
}
catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 3;
}
