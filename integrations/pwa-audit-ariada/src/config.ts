// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

import { DEFAULT_REQUIRED_ICON_SIZES, type AriadaBrowser, type AriadaSeverity, type AuditMode, type PwaAuditOptions } from './contracts.js';

type ConfigReader = (path: string) => Promise<string>;

const ALLOWED_KEYS = new Set([
    '$schema',
    'manifestPath',
    'renderedShellUrl',
    'offlineFallbackUrl',
    'outputDirectory',
    'mode',
    'requiredIconSizes',
    'browser',
    'severityThreshold',
    'timeoutMs'
]);
const ICON_SIZE = /^[1-9]\d*x[1-9]\d*$/;

export class ConfigError extends Error {
    readonly name = 'ConfigError';
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(record: Record<string, unknown>, key: string): string {
    const value = record[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new ConfigError(`Config ${key} must be a non-empty string.`);
    }
    return value;
}

function parseUrl(value: string, key: string): string {
    let parsed: URL;
    try {
        parsed = new URL(value);
    }
    catch {
        throw new ConfigError(`Config ${key} must be an absolute http(s) URL.`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new ConfigError(`Config ${key} must be an absolute http(s) URL.`);
    }
    return parsed.href;
}

function parseMode(value: unknown): AuditMode {
    if (value === undefined)
        return 'gate';
    if (value !== 'gate' && value !== 'report') {
        throw new ConfigError('Config mode must be "gate" or "report".');
    }
    return value;
}

function parseBrowser(value: unknown): AriadaBrowser {
    if (value === undefined)
        return 'chromium';
    if (value !== 'chromium' && value !== 'firefox' && value !== 'webkit') {
        throw new ConfigError('Config browser must be "chromium", "firefox", or "webkit".');
    }
    return value;
}

function parseSeverity(value: unknown): AriadaSeverity {
    if (value === undefined)
        return 'moderate';
    if (value !== 'minor' &&
        value !== 'moderate' &&
        value !== 'serious' &&
        value !== 'critical') {
        throw new ConfigError('Config severityThreshold must be minor, moderate, serious, or critical.');
    }
    return value;
}

function parseRequiredSizes(value: unknown): string[] {
    if (value === undefined)
        return [...DEFAULT_REQUIRED_ICON_SIZES];
    if (!Array.isArray(value) || value.length === 0) {
        throw new ConfigError('Config requiredIconSizes must be a non-empty array.');
    }
    const sizes: string[] = [];
    for (const item of value) {
        if (typeof item !== 'string' || !ICON_SIZE.test(item)) {
            throw new ConfigError('Each requiredIconSizes value must use positive WIDTHxHEIGHT syntax.');
        }
        if (sizes.includes(item)) {
            throw new ConfigError(`Config requiredIconSizes contains duplicate ${item}.`);
        }
        sizes.push(item);
    }
    return sizes.sort((left, right) => left.localeCompare(right, 'en'));
}

export function parseConfig(value: unknown, configDirectory: string): PwaAuditOptions {
    if (!isRecord(value)) {
        throw new ConfigError('PWA audit config must be a JSON object.');
    }
    const unknownKeys = Object.keys(value)
        .filter((key) => !ALLOWED_KEYS.has(key))
        .sort((left, right) => left.localeCompare(right, 'en'));
    if (unknownKeys.length > 0) {
        throw new ConfigError(`Unknown config ${unknownKeys.length === 1 ? 'key' : 'keys'}: ${unknownKeys.join(', ')}.`);
    }
    if ('$schema' in value &&
        (typeof value.$schema !== 'string' || value.$schema.trim().length === 0)) {
        throw new ConfigError('Config $schema must be a non-empty string.');
    }
    const manifestPath = resolve(configDirectory, requiredString(value, 'manifestPath'));
    if (basename(manifestPath) !== 'manifest.webmanifest') {
        throw new ConfigError('Config manifestPath must resolve to a file named manifest.webmanifest.');
    }
    const renderedShellUrl = parseUrl(requiredString(value, 'renderedShellUrl'), 'renderedShellUrl');
    const offlineFallbackUrl = parseUrl(requiredString(value, 'offlineFallbackUrl'), 'offlineFallbackUrl');
    if (renderedShellUrl === offlineFallbackUrl) {
        throw new ConfigError('renderedShellUrl and offlineFallbackUrl must resolve to different URLs.');
    }
    const timeoutValue = value.timeoutMs ?? 30_000;
    if (!Number.isSafeInteger(timeoutValue) ||
        (timeoutValue as number) < 1 ||
        (timeoutValue as number) > 120_000) {
        throw new ConfigError('Config timeoutMs must be an integer from 1 through 120000.');
    }
    return {
        manifestPath,
        renderedShellUrl,
        offlineFallbackUrl,
        outputDirectory: resolve(configDirectory, requiredString(value, 'outputDirectory')),
        mode: parseMode(value.mode),
        requiredIconSizes: parseRequiredSizes(value.requiredIconSizes),
        browser: parseBrowser(value.browser),
        severityThreshold: parseSeverity(value.severityThreshold),
        timeoutMs: timeoutValue as number
    };
}

export async function loadConfig(configPath: string, reader: ConfigReader = (path: string) => readFile(path, 'utf8')): Promise<PwaAuditOptions> {
    const resolvedPath = resolve(configPath);
    let source: string;
    try {
        source = await reader(resolvedPath);
    }
    catch {
        throw new ConfigError('PWA audit config could not be read.');
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(source);
    }
    catch {
        throw new ConfigError('PWA audit config is not valid JSON.');
    }
    return parseConfig(parsed, dirname(resolvedPath));
}
