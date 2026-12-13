// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { access, readFile, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { QuasarAriadaError } from './errors.js';
import type { AriadaBrowser, AriadaMode, AriadaSeverity, QuasarAriadaConfig, QuasarMode } from './types.js';
const CONFIG_KEYS = new Set([
    '$schema',
    'url',
    'outputDir',
    'quasarMode',
    'reportDir',
    'mode',
    'severityThreshold',
    'browser',
    'timeoutMs',
]);
const MODES: ReadonlySet<AriadaMode> = new Set(['gate', 'report']);
const QUASAR_MODES: ReadonlySet<QuasarMode> = new Set(['auto', 'spa', 'pwa', 'ssr', 'dist']);
const BROWSERS: ReadonlySet<AriadaBrowser> = new Set(['chromium', 'firefox', 'webkit']);
const SEVERITIES: ReadonlySet<AriadaSeverity> = new Set(['minor', 'moderate', 'serious', 'critical']);
export async function loadQuasarAriadaConfig(projectRoot: string, configFile: string | false | undefined): Promise<QuasarAriadaConfig> {
    if (configFile === false)
        return {};
    const requestedPath = resolve(projectRoot, configFile ?? 'ariada.quasar.json');
    const exists = await access(requestedPath, constants.R_OK).then(() => true, () => false);
    if (!exists && configFile === undefined)
        return {};
    if (!exists)
        throw new QuasarAriadaError('E_CONFIG', `Configuration file not found: ${requestedPath}`);
    const canonicalPath = await realpath(requestedPath);
    let parsed: unknown;
    try {
        parsed = JSON.parse(await readFile(canonicalPath, 'utf8'));
    }
    catch (error) {
        throw new QuasarAriadaError('E_CONFIG', `Invalid JSON configuration: ${canonicalPath}`, {
            cause: error,
        });
    }
    return parseConfig(parsed);
}
export function parseConfig(value: unknown): QuasarAriadaConfig {
    if (!isRecord(value))
        throw new QuasarAriadaError('E_CONFIG', 'Configuration must be an object');
    assertKnownConfigKeys(value);
    const config: QuasarAriadaConfig = {};
    if (value['url'] !== undefined)
        config.url = nonEmptyString(value['url'], 'url');
    if (value['outputDir'] !== undefined)
        config.outputDir = nonEmptyString(value['outputDir'], 'outputDir');
    if (config.url !== undefined && config.outputDir !== undefined) {
        throw new QuasarAriadaError('E_CONFIG', 'url and outputDir are mutually exclusive');
    }
    if (value['reportDir'] !== undefined)
        config.reportDir = nonEmptyString(value['reportDir'], 'reportDir');
    if (value['mode'] !== undefined)
        config.mode = enumValue(value['mode'], MODES, 'mode');
    if (value['quasarMode'] !== undefined) {
        config.quasarMode = enumValue(value['quasarMode'], QUASAR_MODES, 'quasarMode');
    }
    if (value['browser'] !== undefined)
        config.browser = enumValue(value['browser'], BROWSERS, 'browser');
    if (value['severityThreshold'] !== undefined) {
        config.severityThreshold = enumValue(value['severityThreshold'], SEVERITIES, 'severityThreshold');
    }
    if (value['timeoutMs'] !== undefined) {
        config.timeoutMs = timeoutMsValue(value['timeoutMs']);
    }
    return config;
}
function assertKnownConfigKeys(value: Record<string, unknown>): void {
    for (const key of Object.keys(value)) {
        if (!CONFIG_KEYS.has(key))
            throw new QuasarAriadaError('E_CONFIG', `Unknown configuration key: ${key}`);
    }
}
function timeoutMsValue(value: unknown): number {
    const timeoutMs = value as number;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 300_000) {
        throw new QuasarAriadaError('E_CONFIG', 'timeoutMs must be an integer from 1000 through 300000');
    }
    return timeoutMs;
}
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function nonEmptyString(value: unknown, key: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new QuasarAriadaError('E_CONFIG', `${key} must be a non-empty string`);
    }
    return value;
}
function enumValue<T extends string>(value: unknown, allowed: ReadonlySet<T>, key: string): T {
    if (typeof value !== 'string' || !allowed.has(value as T)) {
        throw new QuasarAriadaError('E_CONFIG', `${key} has an unsupported value`);
    }
    return value as T;
}