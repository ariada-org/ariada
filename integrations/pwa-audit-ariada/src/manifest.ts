// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/manifest.js` and `dist/manifest.d.ts`. The source this
// was built from was never committed; the compiled output is `tsc` with the
// types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { readFile } from 'node:fs/promises';

import type { ManifestAuditReport, ManifestFinding } from './contracts.js';

type ManifestReader = (path: string) => Promise<string>;

const MAX_MANIFEST_BYTES = 1024 * 1024;
const DISPLAY_VALUES = new Set([
    'browser',
    'fullscreen',
    'minimal-ui',
    'standalone'
]);
const SIZE_TOKEN = /^(?:any|[1-9]\d*x[1-9]\d*)$/;
const NAME_FIELDS = [
    ['name', 'manifest.name.invalid', '/name'],
    ['short_name', 'manifest.short-name.invalid', '/short_name']
] as const;
const COLOR_FIELDS = [
    ['theme_color', 'manifest.theme-color.required', '/theme_color'],
    ['background_color', 'manifest.background-color.required', '/background_color']
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0;
}

function compareText(left: string, right: string): number {
    return left < right ? -1 : left > right ? 1 : 0;
}

function finding(code: string, path: string, message: string): ManifestFinding {
    return { code, path, severity: 'error', message };
}

function sortFindings(findings: ManifestFinding[]): ManifestFinding[] {
    return [...findings].sort((left, right) => compareText(left.code, right.code) ||
        compareText(left.path, right.path) ||
        compareText(left.message, right.message));
}

function isValidLanguageTag(value: string): boolean {
    try {
        Intl.getCanonicalLocales(value);
        return true;
    }
    catch {
        return false;
    }
}

function terminalFinding(manifestPath: string, requiredIconSizes: readonly string[], code: string, message: string): ManifestAuditReport {
    return {
        path: manifestPath,
        isValid: false,
        requiredIconSizes: [...requiredIconSizes],
        findings: [finding(code, '/', message)]
    };
}

function collectNameFindings(value: Record<string, unknown>, findings: ManifestFinding[]): boolean {
    let hasUsableName = false;
    for (const [field, code, path] of NAME_FIELDS) {
        if (!(field in value))
            continue;
        if (isNonEmptyString(value[field])) {
            hasUsableName = true;
        }
        else {
            findings.push(finding(code, path, `${field} must be a non-empty string.`));
        }
    }
    return hasUsableName;
}

function collectIconFindings(icon: unknown, index: number, findings: ManifestFinding[], availableSizes: Set<string>): void {
    const iconPath = `/icons/${index}`;
    if (!isRecord(icon)) {
        findings.push(finding('manifest.icon.invalid', iconPath, 'Each icon must be a JSON object.'));
        return;
    }
    if (!isNonEmptyString(icon.src)) {
        findings.push(finding('manifest.icon.src.required', `${iconPath}/src`, 'Icon src must be a non-empty string.'));
    }
    if (!isNonEmptyString(icon.sizes)) {
        findings.push(finding('manifest.icon.sizes.required', `${iconPath}/sizes`, 'Icon sizes must be a non-empty string.'));
        return;
    }
    const tokens = icon.sizes.trim().split(/\s+/);
    if (tokens.some((token) => !SIZE_TOKEN.test(token))) {
        findings.push(finding('manifest.icon.sizes.invalid', `${iconPath}/sizes`, 'Icon sizes must contain only "any" or positive WIDTHxHEIGHT tokens.'));
        return;
    }
    for (const token of tokens)
        availableSizes.add(token);
}

function collectIcons(value: Record<string, unknown>, findings: ManifestFinding[]): Set<string> {
    const availableSizes = new Set<string>();
    if (!Array.isArray(value.icons) || value.icons.length === 0) {
        findings.push(finding('manifest.icons.required', '/icons', 'icons must be a non-empty array.'));
    }
    else {
        for (const [index, icon] of value.icons.entries())
            collectIconFindings(icon, index, findings, availableSizes);
    }
    return availableSizes;
}

function collectRequiredIconSizeFindings(requiredIconSizes: readonly string[], availableSizes: Set<string>, findings: ManifestFinding[]): void {
    for (const requiredSize of [...requiredIconSizes].sort(compareText)) {
        if (!availableSizes.has(requiredSize)) {
            findings.push(finding('manifest.icon-size.required', '/icons', `No icon declares the required size ${requiredSize}.`));
        }
    }
}

function collectColorFindings(value: Record<string, unknown>, findings: ManifestFinding[]): void {
    for (const [field, code, path] of COLOR_FIELDS) {
        if (!isNonEmptyString(value[field])) {
            findings.push(finding(code, path, `${field} must be a non-empty CSS color string.`));
        }
    }
}

function collectLangFinding(value: Record<string, unknown>, findings: ManifestFinding[]): void {
    if (!isNonEmptyString(value.lang)) {
        findings.push(finding('manifest.lang.required', '/lang', 'lang must be a non-empty BCP 47 language tag.'));
    }
    else if (!isValidLanguageTag(value.lang)) {
        findings.push(finding('manifest.lang.invalid', '/lang', 'lang must be a valid BCP 47 language tag.'));
    }
}

function collectDisplayFinding(value: Record<string, unknown>, findings: ManifestFinding[]): void {
    if (!isNonEmptyString(value.display)) {
        findings.push(finding('manifest.display.required', '/display', 'display must be a non-empty string.'));
    }
    else if (!DISPLAY_VALUES.has(value.display)) {
        findings.push(finding('manifest.display.invalid', '/display', 'display must be browser, fullscreen, minimal-ui, or standalone.'));
    }
}

export function auditManifestValue(value: unknown, manifestPath: string, requiredIconSizes: readonly string[]): ManifestAuditReport {
    if (!isRecord(value)) {
        return terminalFinding(manifestPath, requiredIconSizes, 'manifest.document.invalid', 'manifest.webmanifest must contain a JSON object.');
    }
    const findings: ManifestFinding[] = [];
    if (!collectNameFindings(value, findings)) {
        findings.push(finding('manifest.name.required', '/', 'At least one of name or short_name must be a non-empty string.'));
    }
    const availableSizes = collectIcons(value, findings);
    collectRequiredIconSizeFindings(requiredIconSizes, availableSizes, findings);
    collectColorFindings(value, findings);
    collectLangFinding(value, findings);
    collectDisplayFinding(value, findings);
    const sorted = sortFindings(findings);
    return {
        path: manifestPath,
        isValid: sorted.length === 0,
        requiredIconSizes: [...requiredIconSizes],
        findings: sorted
    };
}

export function auditManifestText(source: string, manifestPath: string, requiredIconSizes: readonly string[]): ManifestAuditReport {
    if (Buffer.byteLength(source, 'utf8') > MAX_MANIFEST_BYTES) {
        return terminalFinding(manifestPath, requiredIconSizes, 'manifest.document.too-large', 'manifest.webmanifest exceeds the 1 MiB validation limit.');
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(source);
    }
    catch {
        return terminalFinding(manifestPath, requiredIconSizes, 'manifest.document.invalid-json', 'manifest.webmanifest is not valid JSON.');
    }
    return auditManifestValue(parsed, manifestPath, requiredIconSizes);
}

export async function auditManifestFile(manifestPath: string, requiredIconSizes: readonly string[], reader: ManifestReader = (path: string) => readFile(path, 'utf8')): Promise<ManifestAuditReport> {
    try {
        return auditManifestText(await reader(manifestPath), manifestPath, requiredIconSizes);
    }
    catch {
        return terminalFinding(manifestPath, requiredIconSizes, 'manifest.document.unreadable', 'manifest.webmanifest could not be read.');
    }
}
