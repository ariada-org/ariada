// SPDX-License-Identifier: EUPL-1.2

/**
 * Provider-neutral question and answer shapes for calibrated triage.
 *
 * The three question types mirror the TypeSafe Jev System One API
 * (https://docs.typesafe.ai/api): a yes/no probability (`noul`), a
 * pick-one-of-N with per-option probabilities (`choice`), and an
 * ordered-level rating (`score`). Providers that cannot answer a
 * request return `unevaluated` with a machine-readable reason —
 * never an empty or default answer that reads as "nothing found".
 */

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue }

/** Content every question in a request is evaluated against. */
export type TriageState = JsonValue

export interface NoulCriteria {
  /** What counts as a yes answer. */
  true?: string
  /** What counts as a no answer. */
  false?: string
}

export type Question =
  | { type: "noul"; instructions?: string; criteria?: NoulCriteria }
  | {
      type: "choice"
      instructions?: string
      criteria: Record<string, string | null>
    }
  | { type: "score"; instructions?: string; criteria: string[] }

export type Answer =
  | { type: "noul"; noul: number }
  | {
      type: "choice"
      choice: string
      confidence: number
      probabilities: Record<string, number>
    }
  | {
      type: "score"
      score: number
      confidence: number
      legend: Record<string, string>
      probabilities: Record<string, number>
    }

/** Why a request could not be answered. Absence of an answer is never success. */
export type UnevaluatedReason =
  | "no-key"
  | "unauthorized"
  | "invalid-request"
  | "invalid-question"
  | "rate-limited"
  | "overloaded"
  | "timeout"
  | "budget-exhausted"
  | "network-error"
  | "bad-response"

export type TriageResult =
  | {
      status: "answered"
      answers: Record<string, Answer>
      model: string
      usage?: { inputTokens: number; outputTokens: number }
    }
  | { status: "unevaluated"; reason: UnevaluatedReason; detail?: string }

export interface EvaluationRequest {
  state: TriageState
  questions: Record<string, Question>
}

export interface TriageProvider {
  readonly id: string
  evaluate(request: EvaluationRequest): Promise<TriageResult>
  /** Cumulative serialized request bytes sent (0 for in-process providers). */
  trafficStats?(): { bytesSent: number }
  /** Host requests are sent to, for report transparency. */
  readonly endpointHost?: string
  /**
   * Retry-After hint (ms) from the most recent rate-limit/overload
   * response, when the endpoint sent one. Undefined when unknown.
   */
  lastRetryAfterMs?(): number | undefined
}
