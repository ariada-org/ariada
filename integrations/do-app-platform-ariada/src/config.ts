// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { resolve } from "node:path";

import { WrapperError } from "./errors.js";

export const MODES = ["gate", "report"] as const;
export const BROWSERS = ["chromium", "firefox", "webkit"] as const;
export const SEVERITIES = ["minor", "moderate", "serious", "critical"] as const;

export type WrapperMode = (typeof MODES)[number];
export type BrowserName = (typeof BROWSERS)[number];
export type Severity = (typeof SEVERITIES)[number];

export interface WrapperConfig {
    readonly enabled: boolean;
    readonly mode: WrapperMode;
    readonly target?: string;
    readonly buildOutput?: string;
    readonly outputDir: string;
    readonly browser: BrowserName;
    readonly severityThreshold: Severity;
    readonly timeoutMs: number;
    readonly cwd: string;
}

function optionalValue(value: string | undefined): string | undefined {
    const normalized = value?.trim();
    return normalized === undefined || normalized.length === 0
        ? undefined
        : normalized;
}

function parseBoolean(value: string | undefined, fallback: boolean, name: string): boolean {
    const normalized = value?.trim().toLowerCase();
    if (normalized === undefined || normalized.length === 0)
        return fallback;
    if (normalized === "true" || normalized === "1")
        return true;
    if (normalized === "false" || normalized === "0")
        return false;
    throw new WrapperError("E_CONFIG", `${name} must be true or false`, {
        name,
        value,
    });
}

function parseChoice<T extends string>(value: string | undefined, fallback: T, choices: readonly T[], name: string): T {
    const normalized = optionalValue(value) ?? fallback;
    if (choices.includes(normalized as T))
        return normalized as T;
    throw new WrapperError("E_CONFIG", `${name} has an unsupported value`, {
        name,
        value: normalized,
        allowed: choices,
    });
}

function parseTimeout(value: string | undefined): number {
    const normalized = optionalValue(value) ?? "30000";
    const parsed = Number(normalized);
    if (!Number.isInteger(parsed) || parsed < 1_000 || parsed > 300_000) {
        throw new WrapperError("E_CONFIG", "ARIADA_TIMEOUT_MS must be an integer between 1000 and 300000", { value: normalized });
    }
    return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): WrapperConfig {
    const target = optionalValue(env.ARIADA_TARGET);
    const buildOutput = optionalValue(env.ARIADA_BUILD_OUTPUT);
    return {
        enabled: parseBoolean(env.ARIADA_ENABLED, true, "ARIADA_ENABLED"),
        mode: parseChoice(env.ARIADA_MODE, "gate", MODES, "ARIADA_MODE"),
        ...(target === undefined ? {} : { target }),
        ...(buildOutput === undefined ? {} : { buildOutput }),
        outputDir: resolve(cwd, optionalValue(env.ARIADA_OUTPUT_DIR) ?? "ariada-output"),
        browser: parseChoice(env.ARIADA_BROWSER, "chromium", BROWSERS, "ARIADA_BROWSER"),
        severityThreshold: parseChoice(env.ARIADA_SEVERITY_THRESHOLD, "moderate", SEVERITIES, "ARIADA_SEVERITY_THRESHOLD"),
        timeoutMs: parseTimeout(env.ARIADA_TIMEOUT_MS),
        cwd: resolve(cwd),
    };
}
