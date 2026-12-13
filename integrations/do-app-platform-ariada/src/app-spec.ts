// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/app-spec.js` and `dist/app-spec.d.ts`. The source this
// was built from was never committed; the compiled output is `tsc` with the
// types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { readFile } from "node:fs/promises";

import AjvModule from "ajv";
import { parse as parseYaml } from "yaml";

import { WrapperError } from "./errors.js";

export interface AppSpecValidationResult {
    readonly appName: string;
    readonly preDeployJobName: string;
    readonly scheduledJobNames: readonly string[];
}

interface SpecRecord {
    readonly [key: string]: unknown;
    readonly jobs?: unknown;
    readonly name?: unknown;
    readonly envs?: unknown;
    readonly kind?: unknown;
    readonly build_command?: unknown;
    readonly run_command?: unknown;
    readonly key?: unknown;
    readonly value?: unknown;
}

interface AjvValidationError {
    readonly instancePath?: string;
    readonly message?: string;
}

function asRecord(value: unknown, name: string): SpecRecord {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new WrapperError("E_APP_SPEC_INVALID", `${name} must be an object`);
    }
    return value as SpecRecord;
}

function nonEmptyString(value: unknown, name: string): string {
    if (typeof value !== "string" || value.length === 0) {
        throw new WrapperError("E_APP_SPEC_INVALID", `${name} must be a non-empty string`);
    }
    return value;
}

function formatAjvErrors(errors: readonly AjvValidationError[] | null | undefined): string {
    return (errors ?? [])
        .map((error) => `${error.instancePath || "/"} ${error.message ?? "invalid"}`)
        .join("; ");
}

function envValue(job: SpecRecord, key: string): string | undefined {
    if (!Array.isArray(job.envs))
        return undefined;
    for (const candidate of job.envs) {
        const env = asRecord(candidate, "job env");
        if (env.key === key && typeof env.value === "string")
            return env.value;
    }
    return undefined;
}

const REQUIRED_BUILD_COMMANDS = [
    "npm ci",
    "npm run build",
    "playwright install chromium",
] as const;

function jobRecords(document: SpecRecord): SpecRecord[] {
    if (!Array.isArray(document.jobs)) {
        throw new WrapperError("E_APP_SPEC_INVALID", "jobs must be an array");
    }
    return document.jobs.map((job: unknown, index: number) => asRecord(job, `jobs[${index}]`));
}

function assertUniqueJobNames(jobs: readonly SpecRecord[]): void {
    const names = jobs.map((job, index) => nonEmptyString(job.name, `jobs[${index}].name`));
    if (new Set(names).size !== names.length) {
        throw new WrapperError("E_APP_SPEC_INVALID", "job names must be unique");
    }
}

function singlePreDeployJob(jobs: readonly SpecRecord[]): SpecRecord {
    const preDeployJobs = jobs.filter((job) => job.kind === "PRE_DEPLOY");
    if (preDeployJobs.length !== 1) {
        throw new WrapperError("E_APP_SPEC_INVALID", "App Spec must define exactly one PRE_DEPLOY job");
    }
    const preDeploy = preDeployJobs[0];
    if (preDeploy === undefined) {
        throw new WrapperError("E_APP_SPEC_INVALID", "PRE_DEPLOY job is missing");
    }
    return preDeploy;
}

function requireEnvValue(job: SpecRecord, key: string, expected: string, message: string): void {
    if (envValue(job, key) !== expected) {
        throw new WrapperError("E_APP_SPEC_INVALID", message);
    }
}

function validatePreDeployEnvs(preDeploy: SpecRecord): void {
    requireEnvValue(preDeploy, "ARIADA_MODE", "gate", "PRE_DEPLOY job must set ARIADA_MODE=gate");
    requireEnvValue(preDeploy, "ARIADA_ENABLED", "true", "PRE_DEPLOY job must set ARIADA_ENABLED=true");
}

function validateScheduledJobs(jobs: readonly SpecRecord[]): SpecRecord[] {
    const scheduled = jobs.filter((job) => job.kind === "SCHEDULED");
    for (const job of scheduled) {
        requireEnvValue(job, "ARIADA_MODE", "report", "SCHEDULED jobs must set ARIADA_MODE=report");
        requireEnvValue(job, "ARIADA_ENABLED", "false", "SCHEDULED jobs must be disabled by default");
    }
    return scheduled;
}

function validateJobCommands(jobs: readonly SpecRecord[]): void {
    for (const job of jobs) {
        const buildCommand = nonEmptyString(job.build_command, "job.build_command");
        for (const requiredCommand of REQUIRED_BUILD_COMMANDS) {
            if (!buildCommand.includes(requiredCommand)) {
                throw new WrapperError("E_APP_SPEC_INVALID", `job.build_command must include ${requiredCommand}`);
            }
        }
        if (job.run_command !== "node dist/bin.js") {
            throw new WrapperError("E_APP_SPEC_INVALID", "Every job must run node dist/bin.js");
        }
    }
}

function validatePackageShape(document: SpecRecord): AppSpecValidationResult {
    const jobs = jobRecords(document);
    assertUniqueJobNames(jobs);
    const preDeploy = singlePreDeployJob(jobs);
    validatePreDeployEnvs(preDeploy);
    const scheduled = validateScheduledJobs(jobs);
    validateJobCommands(jobs);
    return {
        appName: nonEmptyString(document.name, "name"),
        preDeployJobName: nonEmptyString(preDeploy.name, "PRE_DEPLOY job name"),
        scheduledJobNames: scheduled.map((job) => nonEmptyString(job.name, "SCHEDULED job name")),
    };
}

export function validateAppSpecText(yamlText: string, schema: unknown): AppSpecValidationResult {
    let document: unknown;
    try {
        document = parseYaml(yamlText);
    }
    catch (error) {
        throw new WrapperError("E_APP_SPEC_INVALID", "App Spec is not valid YAML", {}, { cause: error });
    }
    const documentRecord = asRecord(document, "App Spec");
    const schemaRecord = asRecord(schema, "App Spec schema");
    const ajv = new AjvModule.default({ allErrors: true, strict: true });
    const validate = ajv.compile(schemaRecord);
    if (!validate(documentRecord)) {
        throw new WrapperError("E_APP_SPEC_INVALID", `App Spec schema validation failed: ${formatAjvErrors(validate.errors)}`, { errors: validate.errors ?? [] });
    }
    return validatePackageShape(documentRecord);
}

export async function validateAppSpecFiles(specPath: string, schemaPath: string): Promise<AppSpecValidationResult> {
    const [yamlText, schemaText] = await Promise.all([
        readFile(specPath, "utf8"),
        readFile(schemaPath, "utf8"),
    ]);
    let schema: unknown;
    try {
        schema = JSON.parse(schemaText);
    }
    catch (error) {
        throw new WrapperError("E_APP_SPEC_INVALID", "App Spec schema file is not valid JSON", {}, { cause: error });
    }
    return validateAppSpecText(yamlText, schema);
}
