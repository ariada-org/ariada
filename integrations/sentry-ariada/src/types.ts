// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type AriadaImpact = "critical" | "serious" | "moderate" | "minor";
export type AriadaFindingStatus = "new" | "regressed" | "existing" | "unchanged" | "resolved";
export interface AriadaGate {
    passed: boolean;
    reason?: string;
}
export interface AriadaFinding {
    ruleId: string;
    ruleName?: string;
    page: string;
    selector: string;
    impact: AriadaImpact;
    wcag: readonly string[];
    status: AriadaFindingStatus;
    remediation?: string;
    message?: string;
}
export interface AriadaResult {
    scanId?: string;
    reportUrl?: string;
    gate: AriadaGate;
    findings: readonly AriadaFinding[];
}
export type SentryLevel = "fatal" | "error" | "warning" | "info";
export interface SentryEvent {
    message: string;
    level: SentryLevel;
    logger: "ariada";
    platform: "node";
    fingerprint: readonly string[];
    tags: Readonly<Record<string, string>>;
    extra: Readonly<Record<string, unknown>>;
    environment?: string;
    release?: string;
}
export interface SentryClient {
    captureEvent(event: SentryEvent): unknown;
}
export interface SentryEventOptions {
    environment?: string;
    release?: string;
    project?: string;
}
export interface ReportOptions extends SentryEventOptions {
    client?: SentryClient;
}
export interface ReportSummary {
    sent: number;
    findingEvents: number;
    gateEvent: boolean;
    skippedReason?: "no-actionable-findings";
}
