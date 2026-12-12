// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report.js` and `dist/report.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { buildSentryEvents, SentryConfigurationError } from "./events.js";
import type { ReportOptions, ReportSummary, SentryClient } from "./types.js";

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isSentryClient(value: unknown): value is SentryClient {
    return (isObject(value) && typeof value["captureEvent"] === "function");
}
function normalizeOptions(clientOrOptions: SentryClient | ReportOptions | undefined): ReportOptions {
    if (clientOrOptions === undefined) {
        return {};
    }
    if (isSentryClient(clientOrOptions)) {
        return { client: clientOrOptions };
    }
    if (!isObject(clientOrOptions)) {
        throw new SentryConfigurationError("Expected a Sentry client or report options");
    }
    if (clientOrOptions["client"] !== undefined &&
        !isSentryClient(clientOrOptions["client"])) {
        throw new SentryConfigurationError("options.client must expose captureEvent(event)");
    }
    return clientOrOptions;
}
export async function reportToSentry(input: unknown, clientOrOptions?: SentryClient | ReportOptions): Promise<ReportSummary> {
    const options = normalizeOptions(clientOrOptions);
    const events = buildSentryEvents(input, options);
    const findingEvents = events.filter((event) => event.tags["event_kind"] === "violation").length;
    const hasGateEvent = events.some((event) => event.tags["event_kind"] === "gate-fail");
    if (events.length === 0) {
        return {
            sent: 0,
            findingEvents: 0,
            gateEvent: false,
            skippedReason: "no-actionable-findings",
        };
    }
    if (options.client === undefined) {
        throw new SentryConfigurationError("A Sentry client is required when actionable findings exist");
    }
    for (const event of events) {
        await Promise.resolve(options.client.captureEvent(event));
    }
    return {
        sent: events.length,
        findingEvents,
        gateEvent: hasGateEvent,
    };
}
