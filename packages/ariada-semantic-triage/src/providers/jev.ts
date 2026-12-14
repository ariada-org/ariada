// SPDX-License-Identifier: EUPL-1.2
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.
import {
  defaultFetch,
  parseAnswers,
  postJson,
  statusToReason,
  validateQuestions,
  type FetchLike,
} from "../http.js"
import { maskQuestions, maskState } from "../mask.js"
import type {
  EvaluationRequest,
  Question,
  TriageProvider,
  TriageResult,
} from "../types.js"

export interface JevProviderOptions {
  /** API key, passed by the host. The package never reads the environment. */
  apiKey?: string
  /** API root, e.g. a gateway in front of TypeSafe. Default https://api.typesafe.ai */
  baseUrl?: string
  /** Model alias. Default "jev-latest". */
  model?: string
  /** Injectable fetch for tests. Defaults to global fetch. */
  fetchFn?: FetchLike
  /** Per-request timeout in ms. Default 30000. */
  timeoutMs?: number
  /** Local request budget; past it, evaluations return budget-exhausted. */
  maxRequests?: number
}

export interface JevProvider extends TriageProvider {
  requestsUsed(): number
}

function trimTrailingSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) end--
  return value.slice(0, end)
}

function bodyRecordOf(body: unknown): Record<string, unknown> | null {
  return typeof body === "object" && body !== null
    ? (body as Record<string, unknown>)
    : null
}

function usageOf(
  bodyRecord: Record<string, unknown> | null,
): { inputTokens: number; outputTokens: number } | undefined {
  const usageRecord = bodyRecordOf(bodyRecord?.["usage"])
  const inputTokens = usageRecord?.["input_tokens"]
  const outputTokens = usageRecord?.["output_tokens"]
  return typeof inputTokens === "number" && typeof outputTokens === "number"
    ? { inputTokens, outputTokens }
    : undefined
}

function buildJevBody(model: string, request: EvaluationRequest) {
  return {
    model,
    state: maskState(request.state),
    questions: maskQuestions(request.questions),
  }
}

function answeredFromBody(
  bodyRecord: Record<string, unknown> | null,
  questions: Record<string, Question>,
  fallbackModel: string,
): TriageResult {
  const answers =
    bodyRecord === null ? null : parseAnswers(questions, bodyRecord["answers"])
  if (answers === null) {
    return { status: "unevaluated", reason: "bad-response", detail: "jev: response answers failed validation" }
  }
  const answeredModel =
    typeof bodyRecord?.["model"] === "string" ? bodyRecord["model"] : fallbackModel
  const usage = usageOf(bodyRecord)
  return {
    status: "answered",
    answers,
    model: answeredModel,
    ...(usage === undefined ? {} : { usage }),
  }
}

/**
 * TypeSafe Jev System One provider: POST {baseUrl}/v1/systemone with
 * Bearer auth, per https://docs.typesafe.ai/api. State, instructions
 * and criteria descriptions are masked before the request is built.
 */
export function createJevProvider(options: JevProviderOptions = {}): JevProvider {
  const baseUrl = trimTrailingSlashes(options.baseUrl ?? "https://api.typesafe.ai")
  const model = options.model ?? "jev-latest"
  const timeoutMs = options.timeoutMs ?? 30_000
  const maxRequests = options.maxRequests ?? Number.POSITIVE_INFINITY
  const fetchFn = options.fetchFn ?? defaultFetch()
  let used = 0
  let bytesSentTotal = 0
  let retryAfterMs: number | undefined
  let endpointHost: string
  try {
    endpointHost = new URL(baseUrl).host
  } catch {
    endpointHost = baseUrl
  }

  return {
    id: "jev",
    endpointHost,
    trafficStats() {
      return { bytesSent: bytesSentTotal }
    },
    lastRetryAfterMs() {
      return retryAfterMs
    },
    requestsUsed() {
      return used
    },
    async evaluate(request: EvaluationRequest): Promise<TriageResult> {
      if (!options.apiKey) {
        return { status: "unevaluated", reason: "no-key", detail: "jev: host passed no apiKey" }
      }
      const invalid = validateQuestions(request.questions)
      if (invalid !== null) {
        return { status: "unevaluated", reason: "invalid-question", detail: invalid }
      }
      if (used >= maxRequests) {
        return {
          status: "unevaluated",
          reason: "budget-exhausted",
          detail: `jev: local budget of ${maxRequests} requests exhausted`,
        }
      }
      used += 1
      const body = buildJevBody(model, request)
      bytesSentTotal += new TextEncoder().encode(JSON.stringify(body)).length
      const result = await postJson({
        fetchFn,
        url: `${baseUrl}/v1/systemone`,
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          "Content-Type": "application/json",
        },
        body,
        timeoutMs,
      })
      if (result.kind === "response" && result.retryAfterMs !== undefined) {
        retryAfterMs = result.retryAfterMs
      }
      if (result.kind === "failure") {
        const failure: TriageResult = { status: "unevaluated", reason: result.reason, detail: result.detail }
        return failure
      }
      if (result.status !== 200) {
        return {
          status: "unevaluated",
          reason: statusToReason(result.status),
          detail: `jev: HTTP ${result.status}`,
        }
      }
      return answeredFromBody(bodyRecordOf(result.body), request.questions, model)
    },
  }
}
