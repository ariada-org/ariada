// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/types.js` and `dist/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export type AriadaGateStatus = "failed" | "passed";
export type AriadaImpact = "critical" | "serious" | "moderate" | "minor";
export type PagerDutySeverity = "critical" | "error" | "warning" | "info";
export interface AriadaViolation {
    readonly id: string;
    readonly impact: AriadaImpact;
    readonly message: string;
    readonly count: number;
    readonly helpUrl?: string;
}
export interface AriadaGateResult {
    readonly schemaVersion: "1";
    readonly target: {
        readonly url: string;
    };
    readonly gate: {
        readonly id: string;
        readonly name: string;
        readonly status: AriadaGateStatus;
    };
    readonly violations: readonly AriadaViolation[];
    readonly generatedAt?: string;
}
export interface PagerDutyOptions {
    readonly routingKey: string;
    readonly endpoint?: string;
    readonly source?: string;
    readonly component?: string;
    readonly group?: string;
    readonly eventClass?: string;
    readonly maxTopViolations?: number;
}
export interface ResolveIncidentOptions extends PagerDutyOptions {
    readonly dedupKey?: string;
}
export interface IncidentState {
    readonly status: AriadaGateStatus;
    readonly dedupKey: string;
}
export interface ReconcileIncidentOptions extends PagerDutyOptions {
    readonly prior?: IncidentState;
}
export interface PagerDutyTopViolation {
    readonly id: string;
    readonly impact: AriadaImpact;
    readonly message: string;
    readonly count: number;
    readonly help_url?: string;
}
export interface PagerDutyTriggerEvent {
    readonly routing_key: string;
    readonly event_action: "trigger";
    readonly dedup_key: string;
    readonly payload: {
        readonly summary: string;
        readonly source: string;
        readonly severity: PagerDutySeverity;
        readonly timestamp?: string;
        readonly component: string;
        readonly group: string;
        readonly class: string;
        readonly custom_details: {
            readonly target_url: string;
            readonly gate_id: string;
            readonly gate_name: string;
            readonly gate_status: "failed";
            readonly violation_count: number;
            readonly worst_impact: AriadaImpact;
            readonly top_violations: readonly PagerDutyTopViolation[];
            readonly generated_at?: string;
        };
    };
    readonly links: readonly [
        {
            readonly href: string;
            readonly text: string;
        }
    ];
}
export interface PagerDutyResolveEvent {
    readonly routing_key: string;
    readonly event_action: "resolve";
    readonly dedup_key: string;
}
export type PagerDutyEvent = PagerDutyTriggerEvent | PagerDutyResolveEvent;
export interface PagerDutyHttpRequest {
    readonly method: "POST";
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    readonly body: PagerDutyEvent;
}
export interface PagerDutyHttpResponse {
    readonly status: number;
    readonly body: unknown;
}
export interface PagerDutyTransport {
    send(request: PagerDutyHttpRequest): Promise<PagerDutyHttpResponse>;
}
export interface PagerDutyAcceptedResponse {
    readonly status: "success";
    readonly message: string;
    readonly dedupKey: string;
}
export interface TriggerDelivery {
    readonly event: PagerDutyTriggerEvent;
    readonly response: PagerDutyAcceptedResponse;
}
export interface ResolveDelivery {
    readonly event: PagerDutyResolveEvent;
    readonly response: PagerDutyAcceptedResponse;
}
export type IncidentTransition = {
    readonly action: "trigger";
    readonly state: IncidentState;
    readonly delivery: TriggerDelivery;
} | {
    readonly action: "resolve";
    readonly state: IncidentState;
    readonly delivery: ResolveDelivery;
} | {
    readonly action: "noop";
    readonly reason: "already-triggered" | "no-open-incident";
    readonly state: IncidentState;
};
