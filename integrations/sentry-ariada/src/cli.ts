#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { buildSentryEvents, SentryConfigurationError } from "./events.js";
import { AriadaResultParseError, parseAriadaJson } from "./parse.js";
import { reportToSentry } from "./report.js";
import { createHttpSentryClient } from "./transport.js";
import type { ReportSummary, SentryClient, SentryEvent, SentryEventOptions } from "./types.js";

export interface CliDependencies {
    env: Readonly<Record<string, string | undefined>>;
    readFile(path: string): Promise<string>;
    readStdin(): Promise<string>;
    createClient(dsn: string): SentryClient;
    writeStdout(value: string): void;
    writeStderr(value: string): void;
}
interface CliOptions {
    inputPath: string;
    dryRun: boolean;
    help: boolean;
    environment?: string;
    release?: string;
    project?: string;
}
class CliUsageError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CliUsageError";
    }
}
class CliInputError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "CliInputError";
    }
}
function optionValue(args: readonly string[], index: number): string {
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--") || value.trim().length === 0) {
        throw new CliUsageError(args[index] + " requires a value");
    }
    return value.trim();
}
function parseArguments(args: readonly string[]): CliOptions {
    let inputPath = "-";
    let inputWasSet = false;
    let dryRun = false;
    let help = false;
    let environment;
    let release;
    let project;
    for (let index = 0; index < args.length; index += 1) {
        const argument = args[index];
        if (argument === undefined) {
            continue;
        }
        switch (argument) {
            case "--input":
                inputPath = optionValue(args, index);
                inputWasSet = true;
                index += 1;
                break;
            case "--environment":
                environment = optionValue(args, index);
                index += 1;
                break;
            case "--release":
                release = optionValue(args, index);
                index += 1;
                break;
            case "--project":
                project = optionValue(args, index);
                index += 1;
                break;
            case "--dry-run":
                dryRun = true;
                break;
            case "--help":
            case "-h":
                help = true;
                break;
            default:
                if (argument.startsWith("-")) {
                    throw new CliUsageError("Unknown option: " + argument);
                }
                if (inputWasSet) {
                    throw new CliUsageError("Only one input file may be supplied");
                }
                inputPath = argument;
                inputWasSet = true;
        }
    }
    return {
        inputPath,
        dryRun,
        help,
        ...(environment === undefined ? {} : { environment }),
        ...(release === undefined ? {} : { release }),
        ...(project === undefined ? {} : { project }),
    };
}
function helpText(): string {
    return [
        "Usage: ariada-sentry [input.json] [options]",
        "",
        "Reads Ariada CLI JSON from a file or stdin and reports actionable findings.",
        "",
        "Options:",
        "  --input <path>        Input file; use - for stdin (default)",
        "  --environment <name>  Override SENTRY_ENVIRONMENT",
        "  --release <name>      Override SENTRY_RELEASE",
        "  --project <slug>      Override SENTRY_PROJECT event tag",
        "  --dry-run             Print deterministic events without a DSN or network",
        "  -h, --help            Show this help",
        "",
        "Live delivery reads SENTRY_DSN from the environment.",
    ].join("\n") + "\n";
}
async function processStdin(): Promise<string> {
    let input = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
        input += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    }
    return input;
}
function defaultDependencies(): CliDependencies {
    return {
        env: process.env,
        readFile: (path) => readFile(path, "utf8"),
        readStdin: processStdin,
        createClient: (dsn) => createHttpSentryClient({ dsn }),
        writeStdout: (value) => {
            process.stdout.write(value);
        },
        writeStderr: (value) => {
            process.stderr.write(value);
        },
    };
}
function envValue(env: Readonly<Record<string, string | undefined>>, name: string): string | undefined {
    const value = env[name]?.trim();
    return value === undefined || value.length === 0 ? undefined : value;
}
function reportOptions(options: CliOptions, env: Readonly<Record<string, string | undefined>>): SentryEventOptions {
    const environment = options.environment ?? envValue(env, "SENTRY_ENVIRONMENT");
    const release = options.release ?? envValue(env, "SENTRY_RELEASE");
    const project = options.project ?? envValue(env, "SENTRY_PROJECT");
    return {
        ...(environment === undefined ? {} : { environment }),
        ...(release === undefined ? {} : { release }),
        ...(project === undefined ? {} : { project }),
    };
}
async function readInput(path: string, dependencies: CliDependencies): Promise<string> {
    try {
        return path === "-"
            ? await dependencies.readStdin()
            : await dependencies.readFile(path);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : "unknown error";
        throw new CliInputError("Unable to read " + path + ": " + message);
    }
}
function summaryForEvents(events: readonly SentryEvent[]): ReportSummary {
    const findingEvents = events.filter((event) => event.tags["event_kind"] === "violation").length;
    return {
        sent: 0,
        findingEvents,
        gateEvent: events.some((event) => event.tags["event_kind"] === "gate-fail"),
        ...(events.length === 0
            ? { skippedReason: "no-actionable-findings" as const }
            : {}),
    };
}
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "Unknown error";
}
export async function runCli(argv: readonly string[] = process.argv.slice(2), overrides: Partial<CliDependencies> = {}): Promise<number> {
    const dependencies = {
        ...defaultDependencies(),
        ...overrides,
    };
    try {
        const options = parseArguments(argv);
        if (options.help) {
            dependencies.writeStdout(helpText());
            return 0;
        }
        const input = await readInput(options.inputPath, dependencies);
        const result = parseAriadaJson(input);
        const metadata = reportOptions(options, dependencies.env);
        const events = buildSentryEvents(result, metadata);
        if (options.dryRun) {
            dependencies.writeStdout(JSON.stringify({
                summary: summaryForEvents(events),
                events,
            }, null, 2) + "\n");
            return 0;
        }
        if (events.length === 0) {
            const summary = await reportToSentry(result, metadata);
            dependencies.writeStdout(JSON.stringify(summary) + "\n");
            return 0;
        }
        const dsn = envValue(dependencies.env, "SENTRY_DSN");
        if (dsn === undefined) {
            throw new SentryConfigurationError("SENTRY_DSN is required when actionable findings exist");
        }
        const client = dependencies.createClient(dsn);
        const summary = await reportToSentry(result, {
            ...metadata,
            client,
        });
        dependencies.writeStdout(JSON.stringify(summary) + "\n");
        return 0;
    }
    catch (error) {
        if (error instanceof CliUsageError ||
            error instanceof CliInputError ||
            error instanceof AriadaResultParseError ||
            error instanceof SentryConfigurationError) {
            dependencies.writeStderr(errorMessage(error) + "\n");
            return 2;
        }
        dependencies.writeStderr("Sentry delivery failed: " + errorMessage(error) + "\n");
        return 1;
    }
}
const executable = process.argv[1];
if (executable !== undefined &&
    import.meta.url === pathToFileURL(executable).href) {
    void runCli().then((exitCode) => {
        process.exitCode = exitCode;
    });
}
