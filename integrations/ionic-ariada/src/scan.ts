// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scan.js` and `dist/scan.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { mkdir, readFile, realpath, unlink } from "node:fs/promises";
import { resolve } from "node:path";

import { parseAriadaScanJson } from "./ariada-json.js";
import { BROWSERS, MODES, SEVERITIES, type IonicAriadaResult, type RunIonicAriadaOptions } from "./contracts.js";
import { IonicAriadaError } from "./errors.js";
import { serveIonicBuild, type RunningIonicServer } from "./static-server.js";
import { NodeProcessRunner, resolveAriadaBinPath } from "./subprocess.js";
import { resolveIonicTarget } from "./target.js";

async function removeStaleReport(reportPath: string): Promise<void> {
  try {
    await unlink(reportPath);
  }
  catch (cause) {
    if (!(cause instanceof Error) || !("code" in cause) || cause.code !== "ENOENT")
      throw cause;
  }
}

function validateOptions(options: RunIonicAriadaOptions): void {
  if (options.mode !== undefined && !MODES.includes(options.mode)) {
    throw new IonicAriadaError("INVALID_CONFIG", `mode must be one of: ${MODES.join(", ")}`);
  }
  if (options.browser !== undefined && !BROWSERS.includes(options.browser)) {
    throw new IonicAriadaError("INVALID_CONFIG", `browser must be one of: ${BROWSERS.join(", ")}`);
  }
  if (options.severityThreshold !== undefined && !SEVERITIES.includes(options.severityThreshold)) {
    throw new IonicAriadaError("INVALID_CONFIG", `severityThreshold must be one of: ${SEVERITIES.join(", ")}`);
  }
  if (options.timeoutMs !== undefined && (!Number.isSafeInteger(options.timeoutMs) || options.timeoutMs <= 0)) {
    throw new IonicAriadaError("INVALID_CONFIG", "timeoutMs must be a positive integer");
  }
}

export async function runIonicAriada(options: RunIonicAriadaOptions = {}): Promise<IonicAriadaResult> {
  validateOptions(options);
  const mode = options.mode ?? "gate";
  const browser = options.browser ?? "chromium";
  const severityThreshold = options.severityThreshold ?? "moderate";
  const timeoutMs = options.timeoutMs ?? 30_000;
  const target = await resolveIonicTarget(options);
  const outputDirCandidate = resolve(target.projectRoot, options.outputDir ?? ".ariada/ionic");
  await mkdir(outputDirCandidate, { recursive: true });
  const outputDir = await realpath(outputDirCandidate);
  const reportPath = resolve(outputDir, "scan.json");
  await removeStaleReport(reportPath);
  let server: RunningIonicServer | undefined;
  try {
    const scanUrl = target.kind === "url"
      ? target.url
      : (server = await serveIonicBuild(target.buildDir, options.port ?? 0)).url;
    const runner = options.runner ?? new NodeProcessRunner();
    const ariadaBinPath = options.ariadaBinPath ?? resolveAriadaBinPath();
    const processResult = await runner.run({
      command: process.execPath,
      args: [
        ariadaBinPath,
        "scan",
        scanUrl,
        "--format",
        "json",
        "--output-dir",
        outputDir,
        "--browser",
        browser,
        "--severity-threshold",
        severityThreshold,
        "--timeout-ms",
        String(timeoutMs),
      ],
      cwd: target.projectRoot,
      signal: options.signal,
    });
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
      const suffix = processResult.stderr.trim();
      throw new IonicAriadaError("ARIADA_EXECUTION_FAILED", `Ariada CLI failed with exit code ${String(processResult.exitCode)}${suffix === "" ? "" : `: ${suffix}`}`, { exitCode: processResult.exitCode, signal: processResult.signal });
    }
    let reportText: string;
    try {
      reportText = await readFile(reportPath, "utf8");
    }
    catch (cause) {
      throw new IonicAriadaError("INVALID_ARIADA_JSON", `Ariada did not write the expected report: ${reportPath}`, undefined, { cause });
    }
    const envelope = parseAriadaScanJson(reportText);
    if (envelope.url !== scanUrl) {
      throw new IonicAriadaError("INVALID_ARIADA_JSON", "scan.json URL does not match the invoked target URL");
    }
    if (envelope.exitCode !== processResult.exitCode) {
      throw new IonicAriadaError("INVALID_ARIADA_JSON", "scan.json exitCode does not match the Ariada process exit code");
    }
    const ariadaExitCode = processResult.exitCode;
    return {
      mode,
      target,
      scanUrl,
      reportPath,
      ariadaExitCode,
      gatePassed: ariadaExitCode === 0,
      summary: envelope.summary,
      findings: envelope.findings,
      stdout: processResult.stdout,
      stderr: processResult.stderr,
    };
  }
  finally {
    await server?.close();
  }
}
