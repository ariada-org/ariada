// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/client.js` and `dist/client.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { PagerDutyApiError, PagerDutyConfigError, PagerDutyTransportError, } from "./errors.js";
import { assertValidDedupKey, buildResolveEvent, buildTriggerEvent, createDedupKey, pagerDutyEndpoint, } from "./events.js";
import { parseAriadaResult } from "./parse.js";
import type { IncidentState, IncidentTransition, PagerDutyAcceptedResponse, PagerDutyEvent, PagerDutyHttpRequest, PagerDutyHttpResponse, PagerDutyOptions, PagerDutyTransport, ReconcileIncidentOptions, ResolveDelivery, ResolveIncidentOptions, TriggerDelivery } from "./types.js";

type AcceptedResponseBody = {
    readonly status?: unknown;
    readonly message?: unknown;
    readonly dedup_key?: unknown;
};
function isRecord(value: unknown): value is AcceptedResponseBody {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function decodeResponseBody(body: unknown): unknown {
    if (typeof body !== "string")
        return body;
    if (body.trim() === "")
        return undefined;
    try {
        return JSON.parse(body);
    }
    catch {
        return body;
    }
}
function parseAcceptedResponse(statusCode: number, rawBody: unknown, expectedDedupKey: string): PagerDutyAcceptedResponse {
    const body = decodeResponseBody(rawBody);
    if (statusCode !== 202) {
        throw new PagerDutyApiError(`PagerDuty rejected the event with HTTP ${statusCode}`, statusCode, body);
    }
    if (!isRecord(body) || body.status !== "success" || typeof body.message !== "string" || typeof body.dedup_key !== "string") {
        throw new PagerDutyApiError("PagerDuty returned an invalid success response", statusCode, body);
    }
    if (body.dedup_key !== expectedDedupKey) {
        throw new PagerDutyApiError("PagerDuty returned an unexpected dedup_key", statusCode, body);
    }
    return {
        status: "success",
        message: body.message,
        dedupKey: body.dedup_key,
    };
}
async function sendEvent(event: PagerDutyEvent, options: PagerDutyOptions, transport: PagerDutyTransport): Promise<PagerDutyAcceptedResponse> {
    const request: PagerDutyHttpRequest = {
        method: "POST",
        url: pagerDutyEndpoint(options),
        headers: {
            accept: "application/json",
            "content-type": "application/json",
        },
        body: event,
    };
    let response: PagerDutyHttpResponse;
    try {
        response = await transport.send(request);
    }
    catch (error) {
        const detail = error instanceof Error ? error.message : "unknown transport failure";
        throw new PagerDutyTransportError(`PagerDuty transport failed: ${detail}`, { cause: error });
    }
    if (!Number.isInteger(response.status) || response.status < 100 || response.status > 599) {
        throw new PagerDutyTransportError("PagerDuty transport returned an invalid HTTP status");
    }
    return parseAcceptedResponse(response.status, response.body, event.dedup_key);
}
export async function triggerIncident(result: unknown, options: PagerDutyOptions, transport: PagerDutyTransport): Promise<TriggerDelivery> {
    const event = buildTriggerEvent(result, options);
    const response = await sendEvent(event, options, transport);
    return { event, response };
}
export async function resolveIncident(result: unknown, options: ResolveIncidentOptions, transport: PagerDutyTransport): Promise<ResolveDelivery> {
    const event = buildResolveEvent(result, options);
    const response = await sendEvent(event, options, transport);
    return { event, response };
}
function validatePriorState(value: IncidentState): IncidentState {
    if (value.status !== "failed" && value.status !== "passed") {
        throw new PagerDutyConfigError("prior.status must be failed or passed");
    }
    return { status: value.status, dedupKey: assertValidDedupKey(value.dedupKey) };
}
function baseOptions(options: ReconcileIncidentOptions): PagerDutyOptions {
    return {
        routingKey: options.routingKey,
        ...(options.endpoint === undefined ? {} : { endpoint: options.endpoint }),
        ...(options.source === undefined ? {} : { source: options.source }),
        ...(options.component === undefined ? {} : { component: options.component }),
        ...(options.group === undefined ? {} : { group: options.group }),
        ...(options.eventClass === undefined ? {} : { eventClass: options.eventClass }),
        ...(options.maxTopViolations === undefined ? {} : { maxTopViolations: options.maxTopViolations }),
    };
}
export async function reconcileIncident(input: unknown, options: ReconcileIncidentOptions, transport: PagerDutyTransport): Promise<IncidentTransition> {
    const result = parseAriadaResult(input);
    const dedupKey = createDedupKey(result);
    const prior = options.prior === undefined ? undefined : validatePriorState(options.prior);
    const commonOptions = baseOptions(options);
    if (result.gate.status === "failed") {
        if (prior?.status === "failed") {
            if (prior.dedupKey !== dedupKey) {
                throw new PagerDutyConfigError("prior failed dedupKey does not match the current URL and gate identity; resolve the prior incident explicitly");
            }
            return {
                action: "noop",
                reason: "already-triggered",
                state: { status: "failed", dedupKey },
            };
        }
        const delivery = await triggerIncident(result, commonOptions, transport);
        return {
            action: "trigger",
            state: { status: "failed", dedupKey },
            delivery,
        };
    }
    if (prior?.status === "failed") {
        const delivery = await resolveIncident(result, { ...commonOptions, dedupKey: prior.dedupKey }, transport);
        return {
            action: "resolve",
            state: { status: "passed", dedupKey: prior.dedupKey },
            delivery,
        };
    }
    return {
        action: "noop",
        reason: "no-open-incident",
        state: { status: "passed", dedupKey },
    };
}
export interface FetchTransportOptions {
    readonly fetchImplementation?: typeof globalThis.fetch;
    readonly timeoutMs?: number;
}
export function createFetchTransport(options: FetchTransportOptions = {}): PagerDutyTransport {
    const fetchImplementation = options.fetchImplementation ?? globalThis.fetch;
    if (typeof fetchImplementation !== "function") {
        throw new PagerDutyConfigError("global fetch is unavailable; inject a fetch implementation");
    }
    const timeoutMs = options.timeoutMs ?? 10_000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
        throw new PagerDutyConfigError("timeoutMs must be an integer from 1 to 120000");
    }
    return {
        async send(request) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const response = await fetchImplementation(request.url, {
                    method: request.method,
                    headers: request.headers,
                    body: JSON.stringify(request.body),
                    signal: controller.signal,
                });
                return { status: response.status, body: await response.text() };
            }
            finally {
                clearTimeout(timeout);
            }
        },
    };
}
