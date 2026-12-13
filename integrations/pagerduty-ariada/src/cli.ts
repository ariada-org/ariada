#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { createFetchTransport, PagerDutyConfigError, reconcileIncident, resolveIncident, triggerIncident, type IncidentState, type IncidentTransition, type PagerDutyHttpRequest, type PagerDutyOptions, type PagerDutyTransport, type ResolveDelivery, type TriggerDelivery } from "./index.js";

interface CliOptions {
    command: "sync" | "trigger" | "resolve";
    send: boolean;
    input?: string;
    routingKey?: string;
    endpoint?: string;
    source?: string;
    dedupKey?: string;
    priorStatus?: "failed" | "passed";
    priorDedupKey?: string;
}
const USAGE = `Usage: ariada-pagerduty <sync|trigger|resolve> [options]

Options:
  --input <file>              Ariada JSON file; stdin when omitted
  --routing-key <key>         Overrides PAGERDUTY_ROUTING_KEY
  --endpoint <url>            Overrides PAGERDUTY_EVENTS_URL
  --source <source>           Overrides PAGERDUTY_SOURCE
  --dedup-key <key>           Explicit key for resolve
  --prior-status <status>     passed or failed (sync only)
  --prior-dedup-key <key>     Prior state identity (sync only)
  --send                      Permit HTTP when live-event env guard is true
  --help                      Show this help

Dry-run is the default and never performs HTTP.
Live send requires --send and PAGERDUTY_ALLOW_LIVE_EVENTS=true.
`;
function argumentValue(args: readonly string[], index: number, flag: string): string {
    const value = args[index + 1];
    if (value === undefined || value.startsWith("--")) {
        throw new PagerDutyConfigError(`${flag} requires a value`);
    }
    return value;
}
function parseArgs(args: readonly string[]): "help" | CliOptions {
    if (args.includes("--help") || args[0] === undefined)
        return "help";
    const command = args[0];
    if (command !== "sync" && command !== "trigger" && command !== "resolve") {
        throw new PagerDutyConfigError("first argument must be sync, trigger, or resolve");
    }
    const options: CliOptions = { command, send: false };
    const seen = new Set<string>();
    for (let index = 1; index < args.length; index += 1) {
        const flag = args[index];
        if (flag === undefined)
            break;
        if (seen.has(flag))
            throw new PagerDutyConfigError(`duplicate option ${flag}`);
        seen.add(flag);
        switch (flag) {
            case "--send":
                options.send = true;
                break;
            case "--input":
                options.input = argumentValue(args, index, flag);
                index += 1;
                break;
            case "--routing-key":
                options.routingKey = argumentValue(args, index, flag);
                index += 1;
                break;
            case "--endpoint":
                options.endpoint = argumentValue(args, index, flag);
                index += 1;
                break;
            case "--source":
                options.source = argumentValue(args, index, flag);
                index += 1;
                break;
            case "--dedup-key":
                options.dedupKey = argumentValue(args, index, flag);
                index += 1;
                break;
            case "--prior-status": {
                const value = argumentValue(args, index, flag);
                if (value !== "failed" && value !== "passed") {
                    throw new PagerDutyConfigError("--prior-status must be failed or passed");
                }
                options.priorStatus = value;
                index += 1;
                break;
            }
            case "--prior-dedup-key":
                options.priorDedupKey = argumentValue(args, index, flag);
                index += 1;
                break;
            default:
                throw new PagerDutyConfigError(`unknown option ${flag}`);
        }
    }
    return options;
}
function pagerDutyOptions(cli: CliOptions): PagerDutyOptions {
    const routingKey = cli.routingKey ?? process.env.PAGERDUTY_ROUTING_KEY;
    if (routingKey === undefined || routingKey === "") {
        throw new PagerDutyConfigError("set PAGERDUTY_ROUTING_KEY or pass --routing-key");
    }
    const endpoint = cli.endpoint ?? process.env.PAGERDUTY_EVENTS_URL;
    const source = cli.source ?? process.env.PAGERDUTY_SOURCE;
    return {
        routingKey,
        ...(endpoint === undefined || endpoint === "" ? {} : { endpoint }),
        ...(source === undefined || source === "" ? {} : { source }),
    };
}
function dryRunTransport(requests: PagerDutyHttpRequest[]): PagerDutyTransport {
    return {
        send(request) {
            requests.push(request);
            return Promise.resolve({
                status: 202,
                body: {
                    status: "success",
                    message: "Dry run: event captured, not sent",
                    dedup_key: request.body.dedup_key,
                },
            });
        },
    };
}
function sanitizedRequest(request: PagerDutyHttpRequest) {
    return {
        ...request,
        body: { ...request.body, routing_key: "[REDACTED]" },
    };
}
function deliveryOutput(delivery: TriggerDelivery | ResolveDelivery) {
    return {
        action: delivery.event.event_action,
        dedupKey: delivery.event.dedup_key,
        response: delivery.response,
    };
}
function transitionOutput(transition: IncidentTransition) {
    if (transition.action === "noop") {
        return {
            action: transition.action,
            reason: transition.reason,
            state: transition.state,
        };
    }
    return {
        action: transition.action,
        state: transition.state,
        response: transition.delivery.response,
    };
}
function assertLiveSendAllowed(cli: CliOptions): void {
    if (cli.send && process.env.PAGERDUTY_ALLOW_LIVE_EVENTS !== "true") {
        throw new PagerDutyConfigError("live events are blocked; set PAGERDUTY_ALLOW_LIVE_EVENTS=true and pass --send");
    }
}
function assertCommandOptions(cli: CliOptions): void {
    if (cli.command !== "sync" && (cli.priorStatus !== undefined || cli.priorDedupKey !== undefined)) {
        throw new PagerDutyConfigError("prior-state options are valid only with sync");
    }
    if (cli.command !== "resolve" && cli.dedupKey !== undefined) {
        throw new PagerDutyConfigError("--dedup-key is valid only with resolve");
    }
}
async function readInput(cli: CliOptions): Promise<string> {
    const input = cli.input === undefined
        ? readFileSync(0, "utf8")
        : await readFile(resolve(cli.input), "utf8");
    if (input.trim() === "")
        throw new PagerDutyConfigError("Ariada input is empty");
    return input;
}
function priorStateOf(cli: CliOptions): IncidentState | undefined {
    if ((cli.priorStatus === undefined) !== (cli.priorDedupKey === undefined)) {
        throw new PagerDutyConfigError("--prior-status and --prior-dedup-key must be provided together");
    }
    return cli.priorStatus === undefined || cli.priorDedupKey === undefined
        ? undefined
        : { status: cli.priorStatus, dedupKey: cli.priorDedupKey };
}
async function runCommand(cli: CliOptions, input: string, options: PagerDutyOptions, transport: PagerDutyTransport): Promise<ReturnType<typeof deliveryOutput> | ReturnType<typeof transitionOutput>> {
    if (cli.command === "trigger") {
        return deliveryOutput(await triggerIncident(input, options, transport));
    }
    if (cli.command === "resolve") {
        return deliveryOutput(await resolveIncident(input, { ...options, ...(cli.dedupKey === undefined ? {} : { dedupKey: cli.dedupKey }) }, transport));
    }
    const prior = priorStateOf(cli);
    return transitionOutput(await reconcileIncident(input, { ...options, ...(prior === undefined ? {} : { prior }) }, transport));
}
async function main(): Promise<void> {
    const cli = parseArgs(process.argv.slice(2));
    if (cli === "help") {
        process.stdout.write(USAGE);
        return;
    }
    assertLiveSendAllowed(cli);
    assertCommandOptions(cli);
    const input = await readInput(cli);
    const options = pagerDutyOptions(cli);
    const capturedRequests: PagerDutyHttpRequest[] = [];
    const transport = cli.send ? createFetchTransport() : dryRunTransport(capturedRequests);
    const outcome = await runCommand(cli, input, options, transport);
    process.stdout.write(`${JSON.stringify({
        dryRun: !cli.send,
        ...outcome,
        ...(capturedRequests.length === 0
            ? {}
            : { requests: capturedRequests.map(sanitizedRequest) }),
    }, null, 2)}\n`);
}
void main().catch((error) => {
    const message = error instanceof Error ? error.message : "unknown error";
    process.stderr.write(`ariada-pagerduty: ${message}\n`);
    process.exitCode = 1;
});
