// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner.js` and `dist/scanner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { LitmusAriadaError } from './errors.js';
import { invokeAriadaScanner, type ScannerRequest } from './process.js';
import { MAX_EMAIL_HTML_BYTES, validateEmailHtml, withEmailHtmlServer } from './server.js';
import { SEVERITIES, type CliScanEnvelope, type LitmusHtmlProvider, type LitmusScanOptions, type NormalizedScanOptions } from './types.js';

export type ScannerRunner = (request: ScannerRequest) => Promise<CliScanEnvelope>;

const BROWSERS = new Set(['chromium', 'firefox', 'webkit']);
const CHANNELS = new Set([
    'chrome', 'chrome-beta', 'chrome-dev', 'chrome-canary',
    'msedge', 'msedge-beta', 'msedge-dev', 'msedge-canary',
]);

function boundedInteger(value: number | undefined, fallback: number, name: string): number {
    const result = value ?? fallback;
    if (!Number.isSafeInteger(result) || result <= 0 || result > 10 * 60 * 1000) {
        throw new LitmusAriadaError('INVALID_INPUT', `${name} must be a positive integer no greater than 600000`);
    }
    return result;
}

export function normalizeScanOptions(options: LitmusScanOptions = {}): NormalizedScanOptions {
    const browser = options.browser ?? 'chromium';
    if (!BROWSERS.has(browser))
        throw new LitmusAriadaError('INVALID_INPUT', `Unsupported browser: ${String(browser)}`);
    const severityThreshold = options.severityThreshold ?? 'moderate';
    if (!SEVERITIES.includes(severityThreshold)) {
        throw new LitmusAriadaError('INVALID_INPUT', `Unsupported severity: ${String(severityThreshold)}`);
    }
    const browserChannel = options.browserChannel;
    if (browserChannel !== undefined && !CHANNELS.has(browserChannel)) {
        throw new LitmusAriadaError('INVALID_INPUT', `Unsupported browser channel: ${String(browserChannel)}`);
    }
    if (browserChannel !== undefined && browser !== 'chromium') {
        throw new LitmusAriadaError('INVALID_INPUT', 'browserChannel may be used only with chromium');
    }
    const navigationTimeoutMs = boundedInteger(options.navigationTimeoutMs, 30_000, 'navigationTimeoutMs');
    const processTimeoutMs = boundedInteger(options.processTimeoutMs, 75_000, 'processTimeoutMs');
    if (processTimeoutMs <= navigationTimeoutMs) {
        throw new LitmusAriadaError('INVALID_INPUT', 'processTimeoutMs must exceed navigationTimeoutMs');
    }
    return { browser, browserChannel, severityThreshold, navigationTimeoutMs, processTimeoutMs };
}

async function readEmailFile(path: string): Promise<string> {
    const absolutePath = resolve(path);
    // One open, and both questions asked of the handle. Asking the path twice
    // leaves a gap in which the name can come to mean a different file, and
    // the answer to the first question then vouches for the second one's
    // contents. (Recorded divergence from dist/, whose recovered form asked
    // twice; see the release registry.)
    const handle = await open(absolutePath, 'r').catch((error) => {
        throw new LitmusAriadaError('INVALID_INPUT', `Cannot stat email HTML file: ${absolutePath}`, { cause: error });
    });
    try {
        const metadata = await handle.stat();
        if (!metadata.isFile() || metadata.size > MAX_EMAIL_HTML_BYTES) {
            throw new LitmusAriadaError('INVALID_INPUT', `Email HTML must be a file no larger than ${MAX_EMAIL_HTML_BYTES} bytes`);
        }
        return validateEmailHtml(await handle.readFile('utf8'));
    }
    finally {
        await handle.close();
    }
}

export interface LitmusScanner {
    scanHtml(html: string, options?: LitmusScanOptions): Promise<CliScanEnvelope>;
    scanFile(path: string, options?: LitmusScanOptions): Promise<CliScanEnvelope>;
    scanProvider(provider: LitmusHtmlProvider, reference: string, options?: LitmusScanOptions): Promise<CliScanEnvelope>;
}

export function createLitmusScanner(runner: ScannerRunner = invokeAriadaScanner): LitmusScanner {
    const scanHtml = async (html: string, options: LitmusScanOptions = {}): Promise<CliScanEnvelope> => {
        const source = validateEmailHtml(html);
        const normalized = normalizeScanOptions(options);
        const outputDirectory = await mkdtemp(join(tmpdir(), 'litmus-ariada-scan-'));
        try {
            return await withEmailHtmlServer(source, async (targetUrl) => await runner({ targetUrl, outputDirectory, ...normalized }));
        }
        finally {
            await rm(outputDirectory, { recursive: true, force: true });
        }
    };
    return {
        scanHtml,
        async scanFile(path: string, options: LitmusScanOptions = {}): Promise<CliScanEnvelope> {
            return await scanHtml(await readEmailFile(path), options);
        },
        async scanProvider(provider: LitmusHtmlProvider, reference: string, options: LitmusScanOptions = {}): Promise<CliScanEnvelope> {
            if (reference.trim().length === 0)
                throw new LitmusAriadaError('INVALID_INPUT', 'Provider reference must be non-empty');
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), options.processTimeoutMs ?? 75_000);
            timeout.unref();
            try {
                const document = await provider.getEmailHtml(reference, controller.signal);
                return await scanHtml(document.html, options);
            }
            catch (error) {
                if (error instanceof LitmusAriadaError)
                    throw error;
                throw new LitmusAriadaError('PROVIDER_FAILED', `Litmus HTML provider failed for ${reference}`, { cause: error });
            }
            finally {
                clearTimeout(timeout);
            }
        },
    };
}

const installedScanner = createLitmusScanner();

export const scanLitmusHtml = installedScanner.scanHtml;
export const scanLitmusFile = installedScanner.scanFile;
export const scanWithLitmusProvider = installedScanner.scanProvider;
