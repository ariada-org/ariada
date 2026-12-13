// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/integration.js` and `dist/integration.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.

import { isIP } from 'node:net';

import { MailchimpAriadaError } from './errors.js';
import { runAriadaScanner } from './process.js';
import { withExportedHtmlServer } from './server.js';
import { SEVERITIES, type CliScanEnvelope, type MailchimpScanOptions, type NormalizedScanOptions, type ScannerRunner } from './types.js';

const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;

function positiveInteger(value: number | undefined, fallback: number, name: string): number {
    const result = value ?? fallback;
    if (!Number.isInteger(result) || result <= 0 || result > 10 * 60 * 1000) {
        throw new MailchimpAriadaError('INVALID_INPUT', `${name} must be a positive integer no greater than 600000`);
    }
    return result;
}

export function normalizeScanOptions(options: MailchimpScanOptions = {}): NormalizedScanOptions {
    const browser = options.browser ?? 'chromium';
    if (!BROWSERS.includes(browser)) {
        throw new MailchimpAriadaError('INVALID_INPUT', `Unknown browser: ${String(browser)}`);
    }
    const severityThreshold = options.severityThreshold ?? 'moderate';
    if (!SEVERITIES.includes(severityThreshold)) {
        throw new MailchimpAriadaError('INVALID_INPUT', `Unknown severity threshold: ${String(severityThreshold)}`);
    }
    const navigationTimeoutMs = positiveInteger(options.navigationTimeoutMs, 30_000, 'navigationTimeoutMs');
    const processTimeoutMs = positiveInteger(options.processTimeoutMs, 60_000, 'processTimeoutMs');
    if (processTimeoutMs <= navigationTimeoutMs) {
        throw new MailchimpAriadaError('INVALID_INPUT', 'processTimeoutMs must be greater than navigationTimeoutMs');
    }
    return { browser, severityThreshold, navigationTimeoutMs, processTimeoutMs };
}

function isPrivateIpv4(host: string): boolean {
    const octets = host.split('.').map(Number);
    const first = octets[0] ?? -1;
    const second = octets[1] ?? -1;
    return (first === 0 ||
        first === 10 ||
        first === 127 ||
        (first === 100 && second >= 64 && second <= 127) ||
        (first === 169 && second === 254) ||
        (first === 172 && second >= 16 && second <= 31) ||
        (first === 192 && second === 168) ||
        (first === 198 && (second === 18 || second === 19)) ||
        first >= 224);
}

function isPrivateHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local'))
        return true;
    const kind = isIP(host);
    if (kind === 4)
        return isPrivateIpv4(host);
    if (kind === 6) {
        return (host === '::' ||
            host === '::1' ||
            host.startsWith('fc') ||
            host.startsWith('fd') ||
            /^fe[89ab]/.test(host) ||
            host.startsWith('::ffff:127.') ||
            host.startsWith('::ffff:10.') ||
            host.startsWith('::ffff:192.168.'));
    }
    return false;
}

export function validatePublishedUrl(value: string): string {
    if (value.length === 0 || value.length > 4096) {
        throw new MailchimpAriadaError('INVALID_INPUT', 'Published URL must contain 1 to 4096 characters');
    }
    let url;
    try {
        url = new URL(value);
    }
    catch (error) {
        throw new MailchimpAriadaError('INVALID_INPUT', `Invalid published URL: ${value}`, {
            cause: error,
        });
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new MailchimpAriadaError('INVALID_INPUT', 'Published URL must use http or https');
    }
    if (url.username.length > 0 || url.password.length > 0) {
        throw new MailchimpAriadaError('INVALID_INPUT', 'Published URL must not contain credentials');
    }
    if (isPrivateHost(url.hostname)) {
        throw new MailchimpAriadaError('INVALID_INPUT', 'scan-url accepts only public targets; use scan-export for local HTML');
    }
    return url.toString();
}

export interface MailchimpIntegration {
    scanUrl(url: string, options?: MailchimpScanOptions): Promise<CliScanEnvelope>;
    scanExport(path: string, options?: MailchimpScanOptions): Promise<CliScanEnvelope>;
}

export function createMailchimpIntegration(runner: ScannerRunner = runAriadaScanner): MailchimpIntegration {
    return {
        async scanUrl(url, options = {}) {
            const targetUrl = validatePublishedUrl(url);
            return runner({
                targetUrl,
                allowLoopback: false,
                ...normalizeScanOptions(options),
            });
        },
        async scanExport(path, options = {}) {
            const normalized = normalizeScanOptions(options);
            return withExportedHtmlServer(path, (targetUrl) => runner({ targetUrl, allowLoopback: true, ...normalized }));
        },
    };
}

const installedIntegration = createMailchimpIntegration();

export function scanMailchimpUrl(url: string, options?: MailchimpScanOptions): Promise<CliScanEnvelope> {
    return installedIntegration.scanUrl(url, options);
}

export function scanMailchimpExport(path: string, options?: MailchimpScanOptions): Promise<CliScanEnvelope> {
    return installedIntegration.scanExport(path, options);
}
