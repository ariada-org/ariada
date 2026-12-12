// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { resolve } from 'node:path';

import { ConfigurationError } from './errors.js';
import type { ExitCodeMapping, GateMode, ScanTarget } from './types.js';

export interface TargetInput {
    readonly targetUrl?: string;
    readonly buildOutput?: string;
}

function nonEmpty(value: string | undefined): string | undefined {
    const trimmed = value?.trim();
    return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

function normalizeHttpUrl(value: string, source: string): string {
    let parsed;
    try {
        parsed = new URL(value);
    }
    catch {
        throw new ConfigurationError(`${source} must be a valid HTTP(S) URL`, { value });
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new ConfigurationError(`${source} must use http: or https:`, { value });
    }
    return parsed.href;
}

export function resolveScanTarget(input: TargetInput, env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): ScanTarget {
    const explicitUrl = nonEmpty(input.targetUrl);
    const explicitBuildOutput = nonEmpty(input.buildOutput);
    if (explicitUrl !== undefined && explicitBuildOutput !== undefined) {
        throw new ConfigurationError('Set either --target or --build-output, not both');
    }
    if (explicitUrl !== undefined) {
        return { kind: 'url', url: normalizeHttpUrl(explicitUrl, '--target'), source: '--target' };
    }
    if (explicitBuildOutput !== undefined) {
        return {
            kind: 'build-output',
            directory: resolve(cwd, explicitBuildOutput),
            source: '--build-output',
        };
    }
    const environmentUrl = nonEmpty(env['ARIADA_TARGET_URL']);
    const environmentBuildOutput = nonEmpty(env['ARIADA_BUILD_OUTPUT']);
    if (environmentUrl !== undefined && environmentBuildOutput !== undefined) {
        throw new ConfigurationError('Set either ARIADA_TARGET_URL or ARIADA_BUILD_OUTPUT, not both');
    }
    if (environmentUrl !== undefined) {
        return {
            kind: 'url',
            url: normalizeHttpUrl(environmentUrl, 'ARIADA_TARGET_URL'),
            source: 'ARIADA_TARGET_URL',
        };
    }
    if (environmentBuildOutput !== undefined) {
        return {
            kind: 'build-output',
            directory: resolve(cwd, environmentBuildOutput),
            source: 'ARIADA_BUILD_OUTPUT',
        };
    }
    const renderUrl = nonEmpty(env['RENDER_EXTERNAL_URL']);
    if (renderUrl !== undefined) {
        return {
            kind: 'url',
            url: normalizeHttpUrl(renderUrl, 'RENDER_EXTERNAL_URL'),
            source: 'RENDER_EXTERNAL_URL',
        };
    }
    throw new ConfigurationError('No scan target resolved; set ARIADA_TARGET_URL or ARIADA_BUILD_OUTPUT');
}

export function resolveOutputDirectory(explicit: string | undefined, env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): string {
    const value = nonEmpty(explicit) ?? nonEmpty(env['ARIADA_OUTPUT_DIR']) ?? '.ariada/render';
    return resolve(cwd, value);
}

function parseExitCode(name: string, value: string | undefined, fallback: number): number {
    const normalized = nonEmpty(value);
    if (normalized === undefined)
        return fallback;
    const parsed = Number(normalized);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 255) {
        throw new ConfigurationError(`${name} must be an integer from 0 through 255`, { value });
    }
    return parsed;
}

export function resolveExitCodeMapping(mode: GateMode, env: NodeJS.ProcessEnv = process.env): ExitCodeMapping {
    return {
        clean: parseExitCode('ARIADA_EXIT_CLEAN', env['ARIADA_EXIT_CLEAN'], 0),
        violations: parseExitCode('ARIADA_EXIT_VIOLATIONS', env['ARIADA_EXIT_VIOLATIONS'], mode === 'gate' ? 1 : 0),
        error: parseExitCode('ARIADA_EXIT_ERROR', env['ARIADA_EXIT_ERROR'], 2),
    };
}

export function mapAriadaExitCode(exitCode: number, mapping: ExitCodeMapping): number {
    if (exitCode === 0)
        return mapping.clean;
    if (exitCode === 1)
        return mapping.violations;
    return mapping.error;
}
