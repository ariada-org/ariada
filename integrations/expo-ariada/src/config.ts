// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const ARIADA_BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
export const ARIADA_SEVERITIES = ['minor', 'moderate', 'serious', 'critical'] as const;

export type AriadaBrowser = (typeof ARIADA_BROWSERS)[number];
export type AriadaSeverity = (typeof ARIADA_SEVERITIES)[number];

export interface ExpoAriadaConfig {
    url?: string;
    exportDir?: string;
    outputDir?: string;
    browser?: AriadaBrowser;
    severityThreshold?: AriadaSeverity;
    timeoutMs?: number;
}

export type ExpoAriadaSource = {
    readonly kind: 'url';
    readonly url: string;
} | {
    readonly kind: 'export';
    readonly exportDir: string;
};

export interface NormalizedExpoAriadaConfig {
    readonly source: ExpoAriadaSource;
    readonly outputDir: string;
    readonly browser: AriadaBrowser;
    readonly severityThreshold: AriadaSeverity;
    readonly timeoutMs: number;
}

const CONFIG_KEYS = new Set([
    'url',
    'exportDir',
    'outputDir',
    'browser',
    'severityThreshold',
    'timeoutMs',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown, key: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new TypeError(`${key} must be a non-empty string`);
    }
    return value.trim();
}

function optionalString(input: Record<string, unknown>, key: string, output: ExpoAriadaConfig): void {
    if (Object.hasOwn(input, key)) {
        (output as Record<string, unknown>)[key] = nonEmptyString(input[key], key);
    }
}

export function parseExpoAriadaConfig(value: unknown): ExpoAriadaConfig {
    if (!isRecord(value)) {
        throw new TypeError('Expo Ariada config must be a JSON object');
    }
    for (const key of Object.keys(value)) {
        if (!CONFIG_KEYS.has(key)) {
            throw new TypeError(`Unknown Expo Ariada config key: ${key}`);
        }
    }
    const parsed: ExpoAriadaConfig = {};
    optionalString(value, 'url', parsed);
    optionalString(value, 'exportDir', parsed);
    optionalString(value, 'outputDir', parsed);
    if (Object.hasOwn(value, 'browser')) {
        if (!ARIADA_BROWSERS.includes(value.browser as AriadaBrowser)) {
            throw new TypeError(`browser must be one of: ${ARIADA_BROWSERS.join(', ')}`);
        }
        parsed.browser = value.browser as AriadaBrowser;
    }
    if (Object.hasOwn(value, 'severityThreshold')) {
        if (!ARIADA_SEVERITIES.includes(value.severityThreshold as AriadaSeverity)) {
            throw new TypeError(`severityThreshold must be one of: ${ARIADA_SEVERITIES.join(', ')}`);
        }
        parsed.severityThreshold = value.severityThreshold as AriadaSeverity;
    }
    if (Object.hasOwn(value, 'timeoutMs')) {
        if (typeof value.timeoutMs !== 'number' ||
            !Number.isInteger(value.timeoutMs) ||
            (value.timeoutMs as number) < 1_000 ||
            (value.timeoutMs as number) > 120_000) {
            throw new TypeError('timeoutMs must be an integer between 1000 and 120000');
        }
        parsed.timeoutMs = value.timeoutMs as number;
    }
    return parsed;
}

function normalizeUrl(rawUrl: string): string {
    let url;
    try {
        url = new URL(rawUrl);
    }
    catch {
        throw new TypeError(`url must be a valid http(s) URL: ${rawUrl}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new TypeError(`url must use http or https: ${rawUrl}`);
    }
    if (url.username || url.password) {
        throw new TypeError('url must not contain embedded credentials');
    }
    return url.toString();
}

export function normalizeExpoAriadaConfig(input: ExpoAriadaConfig = {}): NormalizedExpoAriadaConfig {
    const parsed = parseExpoAriadaConfig(input);
    if (parsed.url !== undefined && parsed.exportDir !== undefined) {
        throw new TypeError('Configure either url or exportDir, not both');
    }
    const source: ExpoAriadaSource = parsed.url !== undefined
        ? { kind: 'url', url: normalizeUrl(parsed.url) }
        : { kind: 'export', exportDir: parsed.exportDir ?? 'dist' };
    return {
        source,
        outputDir: parsed.outputDir ?? '.ariada/expo-web',
        browser: parsed.browser ?? 'chromium',
        severityThreshold: parsed.severityThreshold ?? 'moderate',
        timeoutMs: parsed.timeoutMs ?? 30_000,
    };
}
