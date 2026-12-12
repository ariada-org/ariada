// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scan.js` and `dist/scan.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { flattenAriadaFindings, parseAriadaScanJson } from "./ariada-json.js";
import { NativeScriptAriadaError } from "./errors.js";
import { createNodeProcessRunner } from "./process.js";
import { prepareWebViewSource } from "./server.js";
import { WEBVIEW_ONLY_SCOPE, type AriadaCommand, type NativeScriptAriadaOptions, type NativeScriptAriadaResult } from "./types.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_048_576;

export function resolveInstalledAriadaCommand(): AriadaCommand {
  const libraryEntry = fileURLToPath(import.meta.resolve("@ariada-org/cli"));
  return {
    command: process.execPath,
    prefixArgs: [join(dirname(libraryEntry), "bin.js")],
  };
}

export async function scanNativeScriptWebView(options: NativeScriptAriadaOptions): Promise<NativeScriptAriadaResult> {
  const cwd = resolve(options.cwd ?? process.cwd());
  const prepared = await prepareWebViewSource(options.source, cwd);
  const persistentOutput = options.outputDirectory !== undefined;
  const outputDirectory = persistentOutput
    ? resolve(cwd, options.outputDirectory)
    : await mkdtemp(join(tmpdir(), "nativescript-ariada-"));
  try {
    await mkdir(outputDirectory, { recursive: true });
    const browser = options.ariada?.browser ?? "chromium";
    const severityThreshold = options.ariada?.severityThreshold ?? "moderate";
    const timeoutMs = options.ariada?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const maxOutputBytes = options.ariada?.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    const command = options.command ?? resolveInstalledAriadaCommand();
    const args = [
      ...(command.prefixArgs ?? []),
      "scan",
      prepared.url,
      "--format",
      "json",
      "--output-dir",
      outputDirectory,
      "--browser",
      browser,
      "--severity-threshold",
      severityThreshold,
      "--timeout-ms",
      String(timeoutMs),
    ];
    const processResult = await (options.processRunner ?? createNodeProcessRunner()).run({
      command: command.command,
      args,
      cwd,
      timeoutMs: timeoutMs + 15_000,
      maxOutputBytes,
      env: { ...process.env, NO_COLOR: "1" },
    });
    if (processResult.exitCode !== 0 && processResult.exitCode !== 1) {
      throw new NativeScriptAriadaError("ARIADA_EXIT", `Ariada CLI did not complete a scan (exit ${processResult.exitCode ?? "null"})`, {
        details: {
          exitCode: processResult.exitCode,
          signal: processResult.signal,
          stdout: processResult.stdout,
          stderr: processResult.stderr,
        },
      });
    }
    const artifactPath = join(outputDirectory, "scan.json");
    let artifact: string;
    try {
      artifact = await readFile(artifactPath, "utf8");
    }
    catch (cause) {
      throw new NativeScriptAriadaError("ARIADA_OUTPUT_MISSING", "Ariada completed without a readable scan.json artifact", {
        cause,
        details: { artifactPath },
      });
    }
    const envelope = parseAriadaScanJson(artifact);
    if (envelope.exitCode !== processResult.exitCode) {
      throw new NativeScriptAriadaError("ARIADA_RESULT_MISMATCH", "Ariada process and JSON artifact exit codes differ", {
        details: { processExitCode: processResult.exitCode, artifactExitCode: envelope.exitCode },
      });
    }
    if (envelope.url !== prepared.url) {
      throw new NativeScriptAriadaError("ARIADA_RESULT_MISMATCH", "Ariada artifact URL differs from the served WebView URL", {
        details: { targetUrl: prepared.url, artifactUrl: envelope.url },
      });
    }
    return {
      scope: WEBVIEW_ONLY_SCOPE,
      targetUrl: prepared.url,
      findings: flattenAriadaFindings(envelope.report),
      envelope,
      process: processResult,
      ...(persistentOutput ? { artifactPath } : {}),
    };
  }
  finally {
    await prepared.close();
    if (!persistentOutput)
      await rm(outputDirectory, { recursive: true, force: true });
  }
}
