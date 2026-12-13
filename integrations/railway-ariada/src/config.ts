// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.

import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { Ajv2020, type ErrorObject, type ValidateFunction } from "ajv/dist/2020.js";

export type GateMode = "gate" | "report-only";
export type BrowserName = "chromium" | "firefox" | "webkit";
export type SeverityThreshold = "minor" | "moderate" | "serious" | "critical";

export interface FileConfiguration {
    $schema?: string;
    version: 1;
    url?: string;
    buildOutput?: string;
    mode?: GateMode;
    outputDir?: string;
    resultFile?: string;
    browser?: BrowserName;
    severityThreshold?: SeverityThreshold;
    timeoutMs?: number;
    ariadaExecutable?: string;
}

export interface ConfigurationOverrides {
    url?: string;
    buildOutput?: string;
    mode?: GateMode;
    outputDir?: string;
    resultFile?: string;
    browser?: BrowserName;
    severityThreshold?: SeverityThreshold;
    timeoutMs?: number;
    ariadaExecutable?: string;
}

export interface ResolvedConfiguration {
    url?: string;
    buildOutput?: string;
    mode: GateMode;
    outputDir: string;
    resultFile: string;
    browser: BrowserName;
    severityThreshold: SeverityThreshold;
    timeoutMs: number;
    ariadaExecutable: string;
    workingDirectory: string;
}

export interface ResolveConfigurationInput {
    fileConfig?: unknown;
    env?: NodeJS.ProcessEnv;
    overrides?: ConfigurationOverrides;
    cwd?: string;
}

export class ConfigurationError extends Error {
    override readonly name = "ConfigurationError";
}

let validatorPromise: Promise<ValidateFunction> | undefined;

async function loadValidator(): Promise<ValidateFunction> {
    validatorPromise ??= (async () => {
        const candidates = [
            new URL("../ariada-railway.schema.json", import.meta.url),
            new URL("../../ariada-railway.schema.json", import.meta.url),
        ];
        let schemaText: string | undefined;
        for (const candidate of candidates) {
            try {
                schemaText = await readFile(candidate, "utf8");
                break;
            }
            catch (error) {
                if (!isMissingFile(error))
                    throw error;
            }
        }
        if (schemaText === undefined) {
            throw new ConfigurationError("Cannot locate ariada-railway.schema.json");
        }
        const schema = JSON.parse(schemaText);
        if (!isAjvSchema(schema)) {
            throw new ConfigurationError("ariada-railway.schema.json must contain a JSON Schema object");
        }
        const ajv = new Ajv2020({ allErrors: true, strict: true });
        return ajv.compile(schema);
    })();
    return validatorPromise;
}

export async function validateFileConfiguration(value: unknown): Promise<FileConfiguration> {
    const validate = await loadValidator();
    if (!validate(value)) {
        const details = (validate.errors ?? [])
            .map((error: ErrorObject) => `${error.instancePath || "/"} ${error.message ?? "is invalid"}`)
            .join("; ");
        throw new ConfigurationError(`Configuration schema validation failed: ${details}`);
    }
    return value as FileConfiguration;
}

export async function readConfigurationFile(path: string, cwd: string = process.cwd()): Promise<unknown> {
    const absolutePath = resolve(cwd, path);
    let text: string;
    try {
        text = await readFile(absolutePath, "utf8");
    }
    catch (error) {
        throw new ConfigurationError(`Cannot read configuration file ${absolutePath}: ${errorMessage(error)}`);
    }
    try {
        return JSON.parse(text);
    }
    catch (error) {
        throw new ConfigurationError(`Configuration file ${absolutePath} is not valid JSON: ${errorMessage(error)}`);
    }
}

export async function resolveConfiguration(input: ResolveConfigurationInput = {}): Promise<ResolvedConfiguration> {
    const cwd = resolve(input.cwd ?? process.cwd());
    const env = input.env ?? process.env;
    const overrides = input.overrides ?? {};
    const file: FileConfiguration = input.fileConfig === undefined ? {} as FileConfiguration : await validateFileConfiguration(input.fileConfig);
    const target = selectTarget({
        url: cleanOptional(overrides.url),
        buildOutput: cleanOptional(overrides.buildOutput),
    }, {
        url: cleanOptional(env["ARIADA_URL"] ?? env["ARIADA_DEPLOYED_URL"]),
        buildOutput: cleanOptional(env["ARIADA_BUILD_OUTPUT"]),
    }, {
        url: cleanOptional(file.url),
        buildOutput: cleanOptional(file.buildOutput),
    });
    const mode = parseChoice("mode", overrides.mode ?? cleanOptional(env["ARIADA_MODE"]) ?? file.mode ?? "gate", ["gate", "report-only"]);
    const browser = parseChoice("browser", overrides.browser ?? cleanOptional(env["ARIADA_BROWSER"]) ?? file.browser ?? "chromium", ["chromium", "firefox", "webkit"]);
    const severityThreshold = parseChoice("severityThreshold", overrides.severityThreshold ??
        cleanOptional(env["ARIADA_SEVERITY_THRESHOLD"]) ??
        file.severityThreshold ??
        "moderate", ["minor", "moderate", "serious", "critical"]);
    const timeoutMs = parsePositiveInteger("timeoutMs", overrides.timeoutMs ?? env["ARIADA_TIMEOUT_MS"] ?? file.timeoutMs ?? 30_000);
    const outputDir = resolve(cwd, cleanRequired("outputDir", overrides.outputDir ?? env["ARIADA_OUTPUT_DIR"] ?? file.outputDir ?? "./ariada-output"));
    const resultFile = resolve(cwd, cleanRequired("resultFile", overrides.resultFile ??
        env["ARIADA_RESULT_FILE"] ??
        file.resultFile ??
        join(outputDir, "railway-result.json")));
    const ariadaExecutable = cleanRequired("ariadaExecutable", overrides.ariadaExecutable ??
        env["ARIADA_BIN"] ??
        file.ariadaExecutable ??
        "ariada");
    return {
        ...(target.url === undefined ? {} : { url: validateHttpUrl(target.url, "url") }),
        ...(target.buildOutput === undefined
            ? {}
            : { buildOutput: resolve(cwd, target.buildOutput) }),
        mode,
        outputDir,
        resultFile,
        browser,
        severityThreshold,
        timeoutMs,
        ariadaExecutable,
        workingDirectory: cwd,
    };
}

export function validateHttpUrl(value: string, label: string): string {
    let parsed: URL;
    try {
        parsed = new URL(value);
    }
    catch {
        throw new ConfigurationError(`${label} must be a valid HTTP(S) URL`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new ConfigurationError(`${label} must use http or https`);
    }
    if (parsed.username !== "" || parsed.password !== "") {
        throw new ConfigurationError(`${label} must not contain embedded credentials`);
    }
    return value;
}

function selectTarget(...levels: Array<{ url?: string; buildOutput?: string }>): { url?: string; buildOutput?: string } {
    for (const level of levels) {
        if (level.url !== undefined && level.buildOutput !== undefined) {
            throw new ConfigurationError("url and buildOutput are mutually exclusive");
        }
        if (level.url !== undefined)
            return { url: level.url };
        if (level.buildOutput !== undefined)
            return { buildOutput: level.buildOutput };
    }
    return {};
}

function parseChoice<T extends string>(name: string, value: unknown, choices: readonly T[]): T {
    if (typeof value !== "string" || !choices.includes(value as T)) {
        throw new ConfigurationError(`${name} must be one of: ${choices.join(", ")}`);
    }
    return value as T;
}

function parsePositiveInteger(name: string, value: unknown): number {
    const parsed = typeof value === "number" ? value : Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new ConfigurationError(`${name} must be a positive integer`);
    }
    return parsed;
}

function cleanOptional(value: unknown): string | undefined {
    if (value === undefined)
        return undefined;
    if (typeof value !== "string")
        return undefined;
    const cleaned = value.trim();
    return cleaned === "" ? undefined : cleaned;
}

function cleanRequired(name: string, value: unknown): string {
    const cleaned = cleanOptional(value);
    if (cleaned === undefined)
        throw new ConfigurationError(`${name} must be a non-empty string`);
    return cleaned;
}

function isMissingFile(error: unknown): boolean {
    return (error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT");
}

function isAjvSchema(value: unknown): boolean {
    return typeof value === "boolean" || (value !== null && typeof value === "object" && !Array.isArray(value));
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
