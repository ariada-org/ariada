#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { pathToFileURL } from "node:url";

import { ConfigurationError, readConfigurationFile, resolveConfiguration, type ConfigurationOverrides } from "./config.js";
import { runIntegration } from "./integration.js";

interface ParsedArguments {
    configPath?: string;
    help: boolean;
    overrides: ConfigurationOverrides;
}

const HELP = `Usage: ariada-railway [options]

Options:
  --config <path>                 JSON configuration file
  --url <url>                     Public URL to scan
  --build-output <path>           Static HTML file or output directory
  --mode <gate|report-only>       Exit policy (default: gate)
  --output-dir <path>             Ariada artifact directory
  --result-file <path>            Railway wrapper result JSON
  --browser <name>                chromium, firefox, or webkit
  --severity-threshold <level>    minor, moderate, serious, or critical
  --timeout-ms <number>           Navigation timeout
  --ariada-bin <path>             Ariada executable (default: ariada)
  -h, --help                      Show this help
`;

export async function main(argv: readonly string[] = process.argv.slice(2), env: NodeJS.ProcessEnv = process.env): Promise<number> {
    try {
        const parsed = parseArguments(argv);
        if (parsed.help) {
            process.stdout.write(HELP);
            return 0;
        }
        const configPath = parsed.configPath ?? clean(env["ARIADA_CONFIG"]);
        const fileConfig = configPath === undefined ? undefined : await readConfigurationFile(configPath);
        const config = await resolveConfiguration({
            ...(fileConfig === undefined ? {} : { fileConfig }),
            env,
            overrides: parsed.overrides,
        });
        const result = await runIntegration(config, { env });
        process.stdout.write(`${JSON.stringify(result)}\n`);
        return result.processExitCode;
    }
    catch (error) {
        const configurationFailure = error instanceof ConfigurationError;
        process.stderr.write(`${JSON.stringify({
            level: "error",
            code: configurationFailure ? "E_CONFIG" : "E_INTEGRATION",
            message: error instanceof Error ? error.message : String(error),
        })}\n`);
        return configurationFailure ? 2 : 3;
    }
}

interface ArgumentState {
    configPath?: string;
    overrides: ConfigurationOverrides;
}

const MODES: readonly string[] = ["gate", "report-only"];
const BROWSERS: readonly string[] = ["chromium", "firefox", "webkit"];
const SEVERITIES: readonly string[] = ["minor", "moderate", "serious", "critical"];

function requireChoice(value: string, choices: readonly string[], message: string): void {
    if (!choices.includes(value)) {
        throw new ConfigurationError(message);
    }
}

function applyArgument(state: ArgumentState, argument: string | undefined, value: string): void {
    switch (argument) {
        case "--config":
            state.configPath = value;
            break;
        case "--url":
            state.overrides.url = value;
            break;
        case "--build-output":
            state.overrides.buildOutput = value;
            break;
        case "--mode":
            requireChoice(value, MODES, "--mode must be gate or report-only");
            state.overrides.mode = value as ConfigurationOverrides["mode"];
            break;
        case "--output-dir":
            state.overrides.outputDir = value;
            break;
        case "--result-file":
            state.overrides.resultFile = value;
            break;
        case "--browser":
            requireChoice(value, BROWSERS, "--browser must be chromium, firefox, or webkit");
            state.overrides.browser = value as ConfigurationOverrides["browser"];
            break;
        case "--severity-threshold":
            requireChoice(value, SEVERITIES, "--severity-threshold must be minor, moderate, serious, or critical");
            state.overrides.severityThreshold = value as ConfigurationOverrides["severityThreshold"];
            break;
        case "--timeout-ms":
            state.overrides.timeoutMs = Number(value);
            break;
        case "--ariada-bin":
            state.overrides.ariadaExecutable = value;
            break;
        default:
            throw new ConfigurationError(`Unknown argument: ${String(argument)}`);
    }
}

export function parseArguments(argv: readonly string[]): ParsedArguments {
    const state: ArgumentState = { overrides: {} };
    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (argument === "--help" || argument === "-h")
            return { help: true, overrides: state.overrides };
        const value = argv[index + 1];
        if (value === undefined || value.startsWith("--")) {
            throw new ConfigurationError(`Missing value for ${String(argument)}`);
        }
        applyArgument(state, argument, value);
        index += 1;
    }
    return {
        ...(state.configPath === undefined ? {} : { configPath: state.configPath }),
        help: false,
        overrides: state.overrides,
    };
}

function clean(value: string | undefined): string | undefined {
    const cleaned = value?.trim();
    return cleaned === undefined || cleaned === "" ? undefined : cleaned;
}

const entryPath = process.argv[1];
if (entryPath !== undefined && import.meta.url === pathToFileURL(entryPath).href) {
    void main().then((exitCode) => {
        process.exitCode = exitCode;
    });
}
