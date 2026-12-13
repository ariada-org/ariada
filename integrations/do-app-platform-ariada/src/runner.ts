// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/runner.js` and `dist/runner.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { WrapperConfig, WrapperMode } from "./config.js";
import { WrapperError } from "./errors.js";
import { parseAriadaScanJson, type AriadaScanEnvelope, type ImpactCounts } from "./report.js";
import { spawnSubprocess, type RunSubprocess, type SubprocessRequest } from "./subprocess.js";
import { resolveTarget, startStaticTarget, type ResolvedTarget } from "./target.js";

const require = createRequire(import.meta.url);

const RESULT_SCHEMA = "https://ariada.org/schemas/do-app-wrapper-result.v1.json";

export interface SkippedCheckResult {
    readonly $schema: typeof RESULT_SCHEMA;
    readonly status: "skipped";
    readonly mode: WrapperMode;
    readonly exitCode: 0;
    readonly reason: "ARIADA_ENABLED=false";
}

export interface CompletedCheckResult {
    readonly $schema: typeof RESULT_SCHEMA;
    readonly status: "passed" | "blocked" | "reported";
    readonly mode: WrapperMode;
    readonly exitCode: 0 | 1;
    readonly ariadaExitCode: 0 | 1;
    readonly wouldFailGate: boolean;
    readonly targetKind: ResolvedTarget["kind"];
    readonly target: string;
    readonly reportPath: string;
    readonly durationMs: number;
    readonly summary: {
        readonly total: number;
        readonly byImpact: ImpactCounts;
    };
}

export type CheckResult = SkippedCheckResult | CompletedCheckResult;

export interface RunDependencies {
    readonly runSubprocess?: RunSubprocess;
    readonly cliEntrypoint?: string;
    readonly environment?: NodeJS.ProcessEnv;
}

export function resolveAriadaCliEntrypoint(): string {
    const moduleEntry = require.resolve("@ariada-org/cli");
    return join(dirname(moduleEntry), "bin.js");
}

function targetLabel(target: ResolvedTarget): string {
    return target.kind === "url" ? target.url : target.path;
}

function commandRequest(config: WrapperConfig, cliEntrypoint: string, scanUrl: string, runDirectory: string, environment: NodeJS.ProcessEnv): SubprocessRequest {
    return {
        command: process.execPath,
        args: [
            cliEntrypoint,
            "scan",
            scanUrl,
            "--format",
            "json",
            "--output-dir",
            runDirectory,
            "--browser",
            config.browser,
            "--severity-threshold",
            config.severityThreshold,
            "--timeout-ms",
            String(config.timeoutMs),
        ],
        cwd: config.cwd,
        env: environment,
        timeoutMs: config.timeoutMs + 30_000,
    };
}

async function readReport(reportPath: string, expectedUrl: string, ariadaExitCode: number | null): Promise<AriadaScanEnvelope> {
    let contents: string;
    try {
        contents = await readFile(reportPath, "utf8");
    }
    catch (error) {
        throw new WrapperError("E_REPORT_INVALID", "Ariada did not produce the expected scan.json report", { reportPath }, { cause: error });
    }
    const report = parseAriadaScanJson(contents);
    if (report.exitCode !== ariadaExitCode) {
        throw new WrapperError("E_REPORT_INVALID", "Ariada process exit code and scan.json exitCode disagree", { processExitCode: ariadaExitCode, reportExitCode: report.exitCode });
    }
    if (report.url !== expectedUrl) {
        throw new WrapperError("E_REPORT_INVALID", "Ariada scan.json URL does not match the requested target", { expectedUrl, reportUrl: report.url });
    }
    return report;
}

export async function runAriadaCheck(config: WrapperConfig, dependencies: RunDependencies = {}): Promise<CheckResult> {
    if (!config.enabled) {
        return {
            $schema: RESULT_SCHEMA,
            status: "skipped",
            mode: config.mode,
            exitCode: 0,
            reason: "ARIADA_ENABLED=false",
        };
    }
    const target = await resolveTarget({
        ...(config.target === undefined ? {} : { target: config.target }),
        ...(config.buildOutput === undefined
            ? {}
            : { buildOutput: config.buildOutput }),
        cwd: config.cwd,
    });
    await mkdir(config.outputDir, { recursive: true });
    const runDirectory = await mkdtemp(join(config.outputDir, "run-"));
    const reportPath = join(runDirectory, "scan.json");
    const runSubprocess = dependencies.runSubprocess ?? spawnSubprocess;
    const cliEntrypoint = dependencies.cliEntrypoint ?? resolveAriadaCliEntrypoint();
    const environment = dependencies.environment ?? process.env;
    const execute = async (scanUrl: string): Promise<CompletedCheckResult> => {
        const result = await runSubprocess(commandRequest(config, cliEntrypoint, scanUrl, runDirectory, environment));
        if (result.timedOut ||
            (result.exitCode !== 0 && result.exitCode !== 1)) {
            throw new WrapperError("E_ARIADA_EXECUTION", result.timedOut
                ? "Ariada CLI exceeded the process timeout"
                : "Ariada CLI failed before producing a scan outcome", {
                exitCode: result.exitCode,
                signal: result.signal,
                stderr: result.stderr.trim().slice(0, 4_000),
                stdout: result.stdout.trim().slice(0, 4_000),
            });
        }
        const report = await readReport(reportPath, scanUrl, result.exitCode);
        const wouldFailGate = report.exitCode === 1;
        const wrapperExitCode = config.mode === "gate" && wouldFailGate ? 1 : 0;
        const status = config.mode === "report"
            ? "reported"
            : wouldFailGate
                ? "blocked"
                : "passed";
        return {
            $schema: RESULT_SCHEMA,
            status,
            mode: config.mode,
            exitCode: wrapperExitCode,
            ariadaExitCode: report.exitCode,
            wouldFailGate,
            targetKind: target.kind,
            target: targetLabel(target),
            reportPath,
            durationMs: report.durationMs,
            summary: report.summary,
        };
    };
    if (target.kind === "url")
        return execute(target.url);
    const staticTarget = await startStaticTarget(target);
    try {
        return await execute(staticTarget.url);
    }
    finally {
        await staticTarget.close();
    }
}
