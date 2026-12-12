#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/bin.js` and `dist/bin.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { loadConfig } from "./config.js";
import { NativeScriptAriadaError } from "./errors.js";
import { scanNativeScriptWebView } from "./scan.js";
import { WEBVIEW_ONLY_SCOPE } from "./types.js";

function usage(): string {
  return [
    "Usage: nativescript-ariada --config <path>",
    "",
    WEBVIEW_ONLY_SCOPE,
    "",
  ].join("\n");
}

function parseConfigArgument(argv: readonly string[]): string {
  if (argv.length === 1 && (argv[0] === "--help" || argv[0] === "-h"))
    return "";
  if (argv.length !== 2 || argv[0] !== "--config" || !argv[1]) {
    throw new NativeScriptAriadaError("CONFIG_INVALID", "Expected exactly --config <path>");
  }
  return argv[1];
}

export async function runCli(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  try {
    const configPath = parseConfigArgument(argv);
    if (configPath === "") {
      process.stdout.write(usage());
      return 0;
    }
    process.stderr.write(`Scope: ${WEBVIEW_ONLY_SCOPE}\n`);
    const result = await scanNativeScriptWebView(await loadConfig(configPath));
    process.stdout.write(`${JSON.stringify({
      scope: result.scope,
      targetUrl: result.targetUrl,
      findings: result.envelope.summary.total,
      byImpact: result.envelope.summary.byImpact,
      ariadaExitCode: result.envelope.exitCode,
    }, null, 2)}\n`);
    return result.envelope.exitCode;
  }
  catch (cause) {
    const error = cause instanceof NativeScriptAriadaError
      ? cause
      : new NativeScriptAriadaError("ARIADA_EXIT", cause instanceof Error ? cause.message : String(cause), { cause });
    process.stderr.write(`${JSON.stringify({ level: "error", scope: WEBVIEW_ONLY_SCOPE, code: error.code, message: error.message, details: error.details })}\n`);
    return error.code === "CONFIG_INVALID" ? 2 : 3;
  }
}

process.exitCode = await runCli();
