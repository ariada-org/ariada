// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/index.js` and `dist/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export { buildSentryEvents, mapImpactToSentryLevel, SentryConfigurationError } from "./events.js";
export { AriadaResultParseError, parseAriadaJson, parseAriadaResult } from "./parse.js";
export { reportToSentry } from "./report.js";
export { createHttpSentryClient, HttpSentryTransport, SentryDsnError, SentryTransportError, TransportSentryClient } from "./transport.js";
export type { FetchLike, FetchRequestInit, FetchResponse, HttpSentryTransportOptions, SentryTransport } from "./transport.js";
export type { AriadaFinding, AriadaFindingStatus, AriadaGate, AriadaImpact, AriadaResult, ReportOptions, ReportSummary, SentryClient, SentryEvent, SentryEventOptions, SentryLevel } from "./types.js";
