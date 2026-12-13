// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/integration.js` and `dist/integration.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.

import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { ResolvedConfiguration } from "./config.js";
import { parseAriadaScanReport, parseCliJsonErrors, readJsonFile, type AriadaScanReport, type CliJsonError, type ReadJson } from "./report.js";
import { executeSubprocess, type AriadaInvocation, type Execute, type ExecutionResult } from "./subprocess.js";
import { resolveTarget, type ResolvedTarget, type TargetSource } from "./target.js";

const RESULT_SCHEMA = "https://ariada.org/schemas/railway-integration-result.v1.json";
const KNOWN_EXIT_CODES = new Set([0, 1, 2, 3, 4, 5]);

export type AriadaClassification = "ok" | "violations" | "invalid-args" | "runtime-error" | "unimplemented" | "precheck-failed" | "integration-error";

export interface RailwayContext {
    projectId?: string;
    environmentId?: string;
    serviceId?: string;
    deploymentId?: string;
    commitSha?: string;
}

export interface RailwayIntegrationResult {
    $schema: typeof RESULT_SCHEMA;
    provider: "railway";
    mode: ResolvedConfiguration["mode"];
    target: {
        url: string;
        source: TargetSource;
        buildOutput?: string;
    };
    railway: RailwayContext;
    scanPassed: boolean;
    gatePassed: boolean;
    processExitCode: number;
    ariada: {
        exitCode: number | null;
        signal: NodeJS.Signals | null;
        classification: AriadaClassification;
        stdout: string;
        stderr: string;
        errors: CliJsonError[];
        report?: AriadaScanReport;
    };
    diagnostics: {
        integrationError?: string;
    };
}

export type ResolveTarget = (config: ResolvedConfiguration, env: NodeJS.ProcessEnv) => Promise<ResolvedTarget>;
export type WriteResult = (path: string, result: RailwayIntegrationResult) => Promise<void>;

export interface IntegrationDependencies {
    execute?: Execute;
    readJson?: ReadJson;
    resolveTarget?: ResolveTarget;
    writeResult?: WriteResult;
    env?: NodeJS.ProcessEnv;
}

export function buildAriadaInvocation(config: ResolvedConfiguration, targetUrl: string): AriadaInvocation {
    return {
        command: config.ariadaExecutable,
        args: [
            "scan",
            targetUrl,
            "--browser",
            config.browser,
            "--severity-threshold",
            config.severityThreshold,
            "--timeout-ms",
            String(config.timeoutMs),
            "--format",
            "json",
            "--output-dir",
            config.outputDir,
        ],
        cwd: config.workingDirectory,
    };
}

export async function runIntegration(config: ResolvedConfiguration, dependencies: IntegrationDependencies = {}): Promise<RailwayIntegrationResult> {
    const env = dependencies.env ?? process.env;
    const execute = dependencies.execute ?? executeSubprocess;
    const readJson = dependencies.readJson ?? readJsonFile;
    const targetResolver = dependencies.resolveTarget ?? resolveTarget;
    const writeResult = dependencies.writeResult ?? writeResultFile;
    const target = await targetResolver(config, env);
    try {
        const invocation = buildAriadaInvocation(config, target.url);
        let execution: ExecutionResult;
        try {
            execution = await execute(invocation);
        }
        catch (error) {
            const result = createResult(config, target, env, {
                exitCode: null,
                signal: null,
                stdout: "",
                stderr: "",
            }, undefined, `Cannot execute Ariada CLI: ${message(error)}`);
            await writeResult(config.resultFile, result);
            return result;
        }
        let report: AriadaScanReport | undefined;
        let integrationError: string | undefined;
        if (execution.exitCode === 0 || execution.exitCode === 1) {
            try {
                report = parseAriadaScanReport(await readJson(join(config.outputDir, "scan.json")));
                if (report.exitCode !== execution.exitCode) {
                    throw new Error(`Ariada report exitCode ${report.exitCode} does not match process exit ${execution.exitCode}`);
                }
                if (report.url !== target.url) {
                    throw new Error(`Ariada report URL ${report.url} does not match target ${target.url}`);
                }
            }
            catch (error) {
                integrationError = `Cannot consume Ariada scan.json: ${message(error)}`;
            }
        }
        else if (execution.exitCode === null) {
            integrationError = `Ariada process ended without an exit code${execution.signal === null ? "" : ` (${execution.signal})`}`;
        }
        else if (!KNOWN_EXIT_CODES.has(execution.exitCode)) {
            integrationError = `Ariada returned unsupported exit code ${execution.exitCode}`;
        }
        const result = createResult(config, target, env, execution, report, integrationError);
        await writeResult(config.resultFile, result);
        return result;
    }
    finally {
        await target.close();
    }
}

export const writeResultFile: WriteResult = async (path, result) => {
    await mkdir(dirname(path), { recursive: true });
    const temporaryPath = `${path}.${process.pid}.${randomUUID()}.tmp`;
    try {
        await writeFile(temporaryPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
        await rename(temporaryPath, path);
    }
    catch (error) {
        await rm(temporaryPath, { force: true });
        throw error;
    }
};

function createResult(config: ResolvedConfiguration, target: ResolvedTarget, env: NodeJS.ProcessEnv, execution: ExecutionResult, report: AriadaScanReport | undefined, integrationError: string | undefined): RailwayIntegrationResult {
    const hasIntegrationError = integrationError !== undefined;
    const classification = hasIntegrationError
        ? "integration-error"
        : classifyExitCode(execution.exitCode);
    const processExitCode = hasIntegrationError
        ? 3
        : config.mode === "report-only"
            ? 0
            : execution.exitCode ?? 3;
    const scanPassed = !hasIntegrationError && execution.exitCode === 0;
    const gatePassed = !hasIntegrationError && (config.mode === "report-only" || execution.exitCode === 0);
    return {
        $schema: RESULT_SCHEMA,
        provider: "railway",
        mode: config.mode,
        target: {
            url: target.url,
            source: target.source,
            ...(target.buildOutput === undefined ? {} : { buildOutput: target.buildOutput }),
        },
        railway: railwayContext(env),
        scanPassed,
        gatePassed,
        processExitCode,
        ariada: {
            exitCode: execution.exitCode,
            signal: execution.signal,
            classification,
            stdout: execution.stdout,
            stderr: execution.stderr,
            errors: parseCliJsonErrors(execution.stderr),
            ...(report === undefined ? {} : { report }),
        },
        diagnostics: integrationError === undefined ? {} : { integrationError },
    };
}

function classifyExitCode(exitCode: number | null): AriadaClassification {
    switch (exitCode) {
        case 0:
            return "ok";
        case 1:
            return "violations";
        case 2:
            return "invalid-args";
        case 3:
            return "runtime-error";
        case 4:
            return "unimplemented";
        case 5:
            return "precheck-failed";
        default:
            return "integration-error";
    }
}

function railwayContext(env: NodeJS.ProcessEnv): RailwayContext {
    const projectId = clean(env["RAILWAY_PROJECT_ID"]);
    const environmentId = clean(env["RAILWAY_ENVIRONMENT_ID"]);
    const serviceId = clean(env["RAILWAY_SERVICE_ID"]);
    const deploymentId = clean(env["RAILWAY_DEPLOYMENT_ID"]);
    const commitSha = clean(env["RAILWAY_GIT_COMMIT_SHA"]);
    return {
        ...(projectId === undefined ? {} : { projectId }),
        ...(environmentId === undefined ? {} : { environmentId }),
        ...(serviceId === undefined ? {} : { serviceId }),
        ...(deploymentId === undefined ? {} : { deploymentId }),
        ...(commitSha === undefined ? {} : { commitSha }),
    };
}

function clean(value: string | undefined): string | undefined {
    const cleaned = value?.trim();
    return cleaned === undefined || cleaned === "" ? undefined : cleaned;
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
