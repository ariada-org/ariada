// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/transport.js` and `dist/transport.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { randomUUID } from "node:crypto";

import type { SentryClient, SentryEvent } from "./types.js";

export interface SentryTransport {
    send(event: SentryEvent): Promise<void>;
}
export interface FetchResponse {
    readonly ok: boolean;
    readonly status: number;
    text(): Promise<string>;
}
export interface FetchRequestInit {
    readonly method: "POST";
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
}
export type FetchLike = (url: string, init: FetchRequestInit) => Promise<FetchResponse>;
export interface HttpSentryTransportOptions {
    dsn: string;
    fetch?: FetchLike;
    now?: () => Date;
    eventId?: () => string;
}
export class SentryDsnError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "SentryDsnError";
    }
}
export class SentryTransportError extends Error {
    readonly status: number;
    constructor(status: number, responseBody: string) {
        const detail = responseBody.length === 0 ? "" : ": " + responseBody.slice(0, 500);
        super("Sentry delivery failed with HTTP " + String(status) + detail);
        this.name = "SentryTransportError";
        this.status = status;
    }
}
function parseDsn(dsn: string): { endpoint: string; publicDsn: string } {
    if (typeof dsn !== "string" || dsn.trim().length === 0) {
        throw new SentryDsnError("Sentry DSN must not be empty");
    }
    let parsed;
    try {
        parsed = new URL(dsn.trim());
    }
    catch {
        throw new SentryDsnError("Sentry DSN is not a valid URL");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new SentryDsnError("Sentry DSN must use HTTP or HTTPS");
    }
    if (parsed.username.length === 0) {
        throw new SentryDsnError("Sentry DSN is missing its public key");
    }
    if (parsed.search.length > 0 || parsed.hash.length > 0) {
        throw new SentryDsnError("Sentry DSN must not contain query or hash data");
    }
    const pathParts = parsed.pathname.split("/").filter((part) => part.length > 0);
    const projectId = pathParts.pop();
    if (projectId === undefined || !/^[A-Za-z0-9_-]+$/.test(projectId)) {
        throw new SentryDsnError("Sentry DSN is missing a valid project ID");
    }
    const prefix = pathParts.length === 0 ? "" : "/" + pathParts.join("/");
    const endpoint = parsed.origin + prefix + "/api/" + projectId + "/envelope/";
    parsed.password = "";
    return {
        endpoint,
        publicDsn: parsed.toString(),
    };
}
function defaultFetch(url: string, init: FetchRequestInit): Promise<FetchResponse> {
    return globalThis.fetch(url, init);
}
function normalizeEventId(value: string): string {
    const normalized = value.replaceAll("-", "").toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(normalized)) {
        throw new SentryTransportError(0, "event ID generator returned invalid data");
    }
    return normalized;
}
export class HttpSentryTransport implements SentryTransport {
    private readonly endpoint: string;
    private readonly publicDsn: string;
    private readonly fetchImpl: FetchLike;
    private readonly now: () => Date;
    private readonly eventId: () => string;
    constructor(options: HttpSentryTransportOptions) {
        const dsn = parseDsn(options.dsn);
        this.endpoint = dsn.endpoint;
        this.publicDsn = dsn.publicDsn;
        this.fetchImpl = options.fetch ?? defaultFetch;
        this.now = options.now ?? (() => new Date());
        this.eventId = options.eventId ?? randomUUID;
    }
    async send(event: SentryEvent): Promise<void> {
        const eventId = normalizeEventId(this.eventId());
        const sentAt = this.now();
        if (Number.isNaN(sentAt.getTime())) {
            throw new SentryTransportError(0, "clock returned an invalid date");
        }
        const isoTimestamp = sentAt.toISOString();
        const envelope = [
            JSON.stringify({
                event_id: eventId,
                dsn: this.publicDsn,
                sent_at: isoTimestamp,
            }),
            JSON.stringify({ type: "event" }),
            JSON.stringify({
                ...event,
                event_id: eventId,
                timestamp: sentAt.getTime() / 1000,
            }),
        ].join("\n");
        const response = await this.fetchImpl(this.endpoint, {
            method: "POST",
            headers: {
                "content-type": "application/x-sentry-envelope",
            },
            body: envelope,
        });
        if (!response.ok) {
            let body = "";
            try {
                body = (await response.text()).trim();
            }
            catch {
                body = "";
            }
            throw new SentryTransportError(response.status, body);
        }
    }
}
export class TransportSentryClient implements SentryClient {
    private readonly transport: SentryTransport;
    constructor(transport: SentryTransport) {
        this.transport = transport;
    }
    captureEvent(event: SentryEvent): Promise<void> {
        return this.transport.send(event);
    }
}
export function createHttpSentryClient(options: HttpSentryTransportOptions): TransportSentryClient {
    return new TransportSentryClient(new HttpSentryTransport(options));
}
