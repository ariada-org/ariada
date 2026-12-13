// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { stat } from "node:fs/promises";
import { resolve } from "node:path";

import { loadIonicAriadaConfig } from "./config.js";
import { BROWSERS, MODES, SEVERITIES, type Browser, type IonicAriadaConfig, type ScanMode, type Severity } from "./contracts.js";
import { IonicAriadaError } from "./errors.js";
import { runIonicAriada } from "./scan.js";

interface CliIo {
  readonly cwd?: string;
  readonly stdout?: NodeJS.WritableStream;
  readonly stderr?: NodeJS.WritableStream;
}

type MutableIonicAriadaConfig = {
  -readonly [Key in keyof IonicAriadaConfig]: IonicAriadaConfig[Key];
};

const VERSION = "0.1.0";
const DEFAULT_CONFIG = "ariada.ionic.json";
const HELP = `Usage: ionic-ariada [gate|report] [options]

Options:
  --config <path>                 JSON config file (default: ariada.ionic.json when present)
  --project-root <path>           Ionic project root
  --url <url>                     Running Ionic dev-server URL
  --build-dir <path>              Rendered Ionic web build containing index.html
  --capacitor-config <path>       capacitor.config.json containing webDir
  --output-dir <path>             Ariada output directory (default: .ariada/ionic)
  --browser <name>                chromium, firefox, or webkit
  --severity-threshold <level>    critical, serious, moderate, or minor
  --timeout-ms <number>           Ariada navigation timeout
  --port <number>                 Loopback port for a build directory (0 chooses a free port)
  --help                          Show this help
  --version                       Show the package version
`;

function requiredValue(argv: readonly string[], index: number, option: string): string {
  const value = argv[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new IonicAriadaError("INVALID_CONFIG", `${option} requires a value`);
  }
  return value;
}

function parseInteger(value: string, option: string): number {
  if (!/^\d+$/.test(value))
    throw new IonicAriadaError("INVALID_CONFIG", `${option} requires an integer`);
  return Number(value);
}

interface ParsedArguments {
  mode: ScanMode | undefined;
  configPath: string | undefined;
  overrides: MutableIonicAriadaConfig;
  help: boolean;
  version: boolean;
}

function applyBareArgument(argument: string, parsed: ParsedArguments): boolean {
  if (MODES.includes(argument as ScanMode)) {
    if (parsed.mode !== undefined)
      throw new IonicAriadaError("INVALID_CONFIG", "Set gate or report only once");
    parsed.mode = argument as ScanMode;
    return true;
  }
  if (argument === "--help") {
    parsed.help = true;
    return true;
  }
  if (argument === "--version") {
    parsed.version = true;
    return true;
  }
  return false;
}

function applyValueOption(parsed: ParsedArguments, argument: string, value: string): void {
  switch (argument) {
    case "--config":
      parsed.configPath = value;
      break;
    case "--project-root":
      parsed.overrides.projectRoot = value;
      break;
    case "--url":
      parsed.overrides.url = value;
      break;
    case "--build-dir":
      parsed.overrides.buildDir = value;
      break;
    case "--capacitor-config":
      parsed.overrides.capacitorConfig = value;
      break;
    case "--output-dir":
      parsed.overrides.outputDir = value;
      break;
    case "--browser":
      if (!BROWSERS.includes(value as Browser)) {
        throw new IonicAriadaError("INVALID_CONFIG", `--browser must be one of: ${BROWSERS.join(", ")}`);
      }
      parsed.overrides.browser = value as Browser;
      break;
    case "--severity-threshold":
      if (!SEVERITIES.includes(value as Severity)) {
        throw new IonicAriadaError("INVALID_CONFIG", `--severity-threshold must be one of: ${SEVERITIES.join(", ")}`);
      }
      parsed.overrides.severityThreshold = value as Severity;
      break;
    case "--timeout-ms":
      parsed.overrides.timeoutMs = parseInteger(value, argument);
      break;
    case "--port":
      parsed.overrides.port = parseInteger(value, argument);
      break;
    default:
      throw new IonicAriadaError("INVALID_CONFIG", `Unknown argument: ${argument}`);
  }
}

function parseArguments(argv: readonly string[]): ParsedArguments {
  const parsed: ParsedArguments = { mode: undefined, configPath: undefined, overrides: {}, help: false, version: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined)
      continue;
    if (applyBareArgument(argument, parsed))
      continue;
    const value = requiredValue(argv, index, argument);
    index += 1;
    applyValueOption(parsed, argument, value);
  }
  return parsed;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  }
  catch {
    return false;
  }
}

export async function runCli(argv: readonly string[], io: CliIo = {}): Promise<number> {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const cwd = resolve(io.cwd ?? process.cwd());
  try {
    const parsed = parseArguments(argv);
    if (parsed.help) {
      stdout.write(HELP);
      return 0;
    }
    if (parsed.version) {
      stdout.write(`${VERSION}\n`);
      return 0;
    }
    const explicitConfigPath = parsed.configPath === undefined ? undefined : resolve(cwd, parsed.configPath);
    const defaultConfigPath = resolve(cwd, DEFAULT_CONFIG);
    const configPath = explicitConfigPath ?? ((await fileExists(defaultConfigPath)) ? defaultConfigPath : undefined);
    const fileConfig = configPath === undefined ? {} : await loadIonicAriadaConfig(configPath);
    const options = {
      ...fileConfig,
      ...parsed.overrides,
      mode: parsed.mode ?? parsed.overrides.mode ?? fileConfig.mode ?? "gate",
      projectRoot: parsed.overrides.projectRoot ?? fileConfig.projectRoot ?? cwd,
    };
    const result = await runIonicAriada(options);
    stdout.write(`${JSON.stringify({
      mode: result.mode,
      scanUrl: result.scanUrl,
      reportPath: result.reportPath,
      gatePassed: result.gatePassed,
      summary: result.summary,
    }, null, 2)}\n`);
    return result.mode === "report" || result.gatePassed ? 0 : 1;
  }
  catch (cause) {
    const error = cause instanceof IonicAriadaError
      ? cause
      : new IonicAriadaError("ARIADA_EXECUTION_FAILED", cause instanceof Error ? cause.message : String(cause));
    stderr.write(`${JSON.stringify({ level: "error", code: error.code, message: error.message, details: error.details })}\n`);
    return error.code === "INVALID_CONFIG" || error.code.startsWith("TARGET_") ? 2 : 3;
  }
}
