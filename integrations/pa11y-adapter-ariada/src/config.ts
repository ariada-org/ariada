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
import { join, resolve } from 'node:path';

import type { AdapterPlan, AriadaBrowser, AriadaSeverity, Pa11yLevel, ParsedCliArguments, ReporterName, ScanJob } from './contracts.js';
const REPORTERS = ['cli', 'json', 'csv'] as const;
const LEVELS = ['error', 'warning', 'notice'] as const;
const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
const DEFAULT_KEYS = new Set([
    'browser',
    'ignore',
    'includeNotices',
    'includeWarnings',
    'level',
    'reporters',
    'standard',
    'threshold',
    'timeout'
]);
const URL_KEYS = new Set([
    'browser',
    'ignore',
    'includeNotices',
    'includeWarnings',
    'standard',
    'timeout',
    'url'
]);
const TOP_LEVEL_KEYS = new Set(['defaults', 'urls']);
const SEVERITY_BY_LEVEL: Record<Pa11yLevel, AriadaSeverity> = {
    error: 'serious',
    warning: 'moderate',
    notice: 'minor'
};
interface CompatibleOptions {
    browser?: AriadaBrowser;
    ignore?: string[];
    includeNotices?: boolean;
    includeWarnings?: boolean;
    standard?: string;
    timeoutMs?: number;
}
interface ConfigDefaults extends CompatibleOptions {
    level?: Pa11yLevel;
    threshold?: number;
    reporter?: ReporterName;
}
interface ConfigUrlEntry {
    url: string;
    options: CompatibleOptions;
}
interface ParsedConfig {
    defaults: ConfigDefaults;
    urls: ConfigUrlEntry[];
}
export class ConfigurationError extends Error {
    override readonly name = 'ConfigurationError';
}
function parseChoice<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
    if (typeof value !== 'string' || !allowed.includes(value as T)) {
        throw new ConfigurationError(`${label} must be one of: ${allowed.join(', ')}`);
    }
    return value as T;
}
function parseCliInteger(value: string, label: string, minimum: number): number {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < minimum) {
        throw new ConfigurationError(`${label} must be an integer greater than or equal to ${minimum}`);
    }
    return parsed;
}
function splitIgnore(values: string[]): string[] {
    return values
        .flatMap((value) => value.split(';'))
        .map((value) => value.trim())
        .filter((value) => value.length > 0);
}
export function parseCliArguments(argv: readonly string[]): ParsedCliArguments {
    const parsed: ParsedCliArguments = {
        mode: 'run',
        urls: [],
        ignore: []
    };
    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (argument === undefined) {
            continue;
        }
        if (argument === '--') {
            parsed.urls.push(...argv.slice(index + 1));
            break;
        }
        if (!argument.startsWith('-') || argument === '-') {
            parsed.urls.push(argument);
            continue;
        }
        const equalsIndex = argument.startsWith('--') ? argument.indexOf('=') : -1;
        const flag = equalsIndex > 0 ? argument.slice(0, equalsIndex) : argument;
        const inlineValue = equalsIndex > 0 ? argument.slice(equalsIndex + 1) : undefined;
        const takeValue = (): string => {
            if (inlineValue !== undefined) {
                if (inlineValue.length === 0) {
                    throw new ConfigurationError(`${flag} requires a value`);
                }
                return inlineValue;
            }
            index += 1;
            const value = argv[index];
            if (value === undefined) {
                throw new ConfigurationError(`${flag} requires a value`);
            }
            return value;
        };
        const rejectInlineValue = (): void => {
            if (inlineValue !== undefined) {
                throw new ConfigurationError(`${flag} does not accept a value`);
            }
        };
        switch (flag) {
            case '-h':
            case '--help':
                rejectInlineValue();
                parsed.mode = 'help';
                break;
            case '-V':
            case '--version':
                rejectInlineValue();
                parsed.mode = 'version';
                break;
            case '-c':
            case '--config':
                parsed.configPath = takeValue();
                break;
            case '-r':
            case '--reporter':
                parsed.reporter = parseChoice(takeValue(), REPORTERS, '--reporter');
                break;
            case '-j':
            case '--json':
                rejectInlineValue();
                parsed.reporter = 'json';
                break;
            case '-s':
            case '--standard':
                parsed.standard = takeValue();
                break;
            case '-t':
            case '--timeout':
                parsed.timeoutMs = parseCliInteger(takeValue(), '--timeout', 1);
                break;
            case '-l':
            case '--level':
                parsed.level = parseChoice(takeValue(), LEVELS, '--level');
                break;
            case '-T':
            case '--threshold':
                parsed.threshold = parseCliInteger(takeValue(), '--threshold', 0);
                break;
            case '-i':
            case '--ignore':
                parsed.ignore.push(...splitIgnore([takeValue()]));
                break;
            case '--include-warnings':
                rejectInlineValue();
                parsed.includeWarnings = true;
                break;
            case '--include-notices':
                rejectInlineValue();
                parsed.includeNotices = true;
                break;
            case '--browser':
                parsed.browser = parseChoice(takeValue(), BROWSERS, '--browser');
                break;
            default:
                throw new ConfigurationError(`Unsupported option: ${flag}`);
        }
    }
    parsed.ignore = splitIgnore(parsed.ignore);
    return parsed;
}
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function assertOnlyKeys(value: Record<string, unknown>, allowed: ReadonlySet<string>, location: string): void {
    const unsupported = Object.keys(value)
        .filter((key) => !allowed.has(key))
        .sort((left, right) => left.localeCompare(right, 'en'));
    if (unsupported.length > 0) {
        throw new ConfigurationError(`${location} contains unsupported option(s): ${unsupported.join(', ')}`);
    }
}
function readBoolean(value: unknown, label: string): boolean {
    if (typeof value !== 'boolean') {
        throw new ConfigurationError(`${label} must be a boolean`);
    }
    return value;
}
function readConfigInteger(value: unknown, label: string, minimum: number): number {
    if (!Number.isSafeInteger(value) || (value as number) < minimum) {
        throw new ConfigurationError(`${label} must be an integer greater than or equal to ${minimum}`);
    }
    return value as number;
}
function readIgnore(value: unknown, label: string): string[] {
    if (typeof value === 'string') {
        return splitIgnore([value]);
    }
    if (Array.isArray(value) &&
        value.every((item) => typeof item === 'string')) {
        return splitIgnore(value);
    }
    throw new ConfigurationError(`${label} must be a string or string array`);
}
function parseCompatibleOptions(raw: Record<string, unknown>, location: string, allowedKeys: ReadonlySet<string>): CompatibleOptions {
    assertOnlyKeys(raw, allowedKeys, location);
    const options: CompatibleOptions = {};
    if (raw['browser'] !== undefined) {
        options.browser = parseChoice(raw['browser'], BROWSERS, `${location}.browser`);
    }
    if (raw['ignore'] !== undefined) {
        options.ignore = readIgnore(raw['ignore'], `${location}.ignore`);
    }
    if (raw['includeNotices'] !== undefined) {
        options.includeNotices = readBoolean(raw['includeNotices'], `${location}.includeNotices`);
    }
    if (raw['includeWarnings'] !== undefined) {
        options.includeWarnings = readBoolean(raw['includeWarnings'], `${location}.includeWarnings`);
    }
    if (raw['standard'] !== undefined) {
        if (typeof raw['standard'] !== 'string') {
            throw new ConfigurationError(`${location}.standard must be a string`);
        }
        options.standard = raw['standard'];
    }
    if (raw['timeout'] !== undefined) {
        options.timeoutMs = readConfigInteger(raw['timeout'], `${location}.timeout`, 1);
    }
    return options;
}
function parseDefaults(raw: unknown): ConfigDefaults {
    if (raw === undefined) {
        return {};
    }
    if (!isRecord(raw)) {
        throw new ConfigurationError('config.defaults must be an object');
    }
    const defaults: ConfigDefaults = parseCompatibleOptions(raw, 'config.defaults', DEFAULT_KEYS);
    if (raw['level'] !== undefined) {
        defaults.level = parseChoice(raw['level'], LEVELS, 'config.defaults.level');
    }
    if (raw['threshold'] !== undefined) {
        defaults.threshold = readConfigInteger(raw['threshold'], 'config.defaults.threshold', 0);
    }
    if (raw['reporters'] !== undefined) {
        const reporters = raw['reporters'];
        if (!Array.isArray(reporters) ||
            reporters.length !== 1 ||
            typeof reporters[0] !== 'string') {
            throw new ConfigurationError('config.defaults.reporters must contain exactly one built-in reporter');
        }
        defaults.reporter = parseChoice(reporters[0], REPORTERS, 'config.defaults.reporters[0]');
    }
    return defaults;
}
function parseUrls(raw: unknown): ConfigUrlEntry[] {
    if (raw === undefined) {
        return [];
    }
    if (!Array.isArray(raw)) {
        throw new ConfigurationError('config.urls must be an array');
    }
    return raw.map((entry, index) => {
        if (typeof entry === 'string') {
            return { url: entry, options: {} };
        }
        if (!isRecord(entry)) {
            throw new ConfigurationError(`config.urls[${index}] must be a string or object`);
        }
        assertOnlyKeys(entry, URL_KEYS, `config.urls[${index}]`);
        if (typeof entry['url'] !== 'string') {
            throw new ConfigurationError(`config.urls[${index}].url must be a string`);
        }
        return {
            url: entry['url'],
            options: parseCompatibleOptions(entry, `config.urls[${index}]`, URL_KEYS)
        };
    });
}
function parseConfig(raw: unknown): ParsedConfig {
    if (!isRecord(raw)) {
        throw new ConfigurationError('Pa11y config must contain a JSON object');
    }
    assertOnlyKeys(raw, TOP_LEVEL_KEYS, 'config');
    return {
        defaults: parseDefaults(raw['defaults']),
        urls: parseUrls(raw['urls'])
    };
}
function isMissingFile(error: unknown): boolean {
    return isRecord(error) && error['code'] === 'ENOENT';
}
async function readPa11yConfig(cwd: string, configuredPath: string | undefined): Promise<ParsedConfig> {
    const explicit = configuredPath !== undefined;
    const path = explicit ? resolve(cwd, configuredPath) : join(cwd, '.pa11yci');
    let contents: string;
    try {
        contents = await readFile(path, 'utf8');
    }
    catch (error) {
        if (!explicit && isMissingFile(error)) {
            return { defaults: {}, urls: [] };
        }
        throw new ConfigurationError(`Unable to read Pa11y config ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
        const raw: unknown = JSON.parse(contents);
        return parseConfig(raw);
    }
    catch (error) {
        if (error instanceof ConfigurationError) {
            throw error;
        }
        throw new ConfigurationError(`Pa11y config ${path} must be valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
}
function validateUrl(value: string): string {
    const url = value.trim();
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            throw new Error('unsupported protocol');
        }
    }
    catch {
        throw new ConfigurationError(`Only absolute http(s) URLs are supported by Ariada: ${value}`);
    }
    return url;
}
function compareText(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}
function uniqueSorted(values: string[]): string[] {
    return [...new Set(values)].sort(compareText);
}
export async function loadAdapterPlan(cli: ParsedCliArguments, options: {
    cwd?: string;
} = {}): Promise<AdapterPlan> {
    if (cli.mode !== 'run') {
        throw new ConfigurationError('Help and version modes do not produce a scan plan');
    }
    const cwd = options.cwd ?? process.cwd();
    const config = await readPa11yConfig(cwd, cli.configPath);
    const level = cli.level ?? config.defaults.level ?? 'error';
    const threshold = cli.threshold ?? config.defaults.threshold ?? 0;
    const reporter = cli.reporter ?? config.defaults.reporter ?? 'cli';
    const severityThreshold = SEVERITY_BY_LEVEL[level];
    const sources: ConfigUrlEntry[] = [
        ...config.urls,
        ...cli.urls.map((url) => ({ url, options: {} }))
    ];
    if (sources.length === 0) {
        throw new ConfigurationError('No URLs supplied. Pass an http(s) URL or add config.urls to .pa11yci');
    }
    const seen = new Set<string>();
    const jobs: ScanJob[] = [];
    for (const source of sources) {
        const url = validateUrl(source.url);
        if (seen.has(url)) {
            continue;
        }
        seen.add(url);
        const standard = cli.standard ??
            source.options.standard ??
            config.defaults.standard ??
            'WCAG2AA';
        if (standard !== 'WCAG2AA') {
            throw new ConfigurationError(`Ariada's fixed ruleset only supports the WCAG2AA compatibility label, not ${standard}`);
        }
        const requestedWarnings = cli.includeWarnings ??
            source.options.includeWarnings ??
            config.defaults.includeWarnings ??
            false;
        const requestedNotices = cli.includeNotices ??
            source.options.includeNotices ??
            config.defaults.includeNotices ??
            false;
        jobs.push({
            url,
            scan: {
                browser: cli.browser ??
                    source.options.browser ??
                    config.defaults.browser ??
                    'chromium',
                timeoutMs: cli.timeoutMs ??
                    source.options.timeoutMs ??
                    config.defaults.timeoutMs ??
                    30_000,
                severityThreshold
            },
            includeWarnings: requestedWarnings || level !== 'error',
            includeNotices: requestedNotices || level === 'notice',
            ignore: uniqueSorted([
                ...(config.defaults.ignore ?? []),
                ...(source.options.ignore ?? []),
                ...cli.ignore
            ])
        });
    }
    return { jobs, reporter, level, threshold };
}
