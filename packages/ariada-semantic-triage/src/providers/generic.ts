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

export interface GenericProviderOptions {
  /** API key when the server requires one. Self-hosted servers may not. */
  apiKey?: string
  /** Versioned API root, e.g. https://api.openai.com/v1 or a self-hosted gateway root. */
  baseUrl: string
  /** Model name the server expects. */
  model: string
  /** Injectable fetch for tests. Defaults to global fetch. */
  fetchFn?: FetchLike
  /** Per-request timeout in ms. Default 30000. */
  timeoutMs?: number
  /** Local request budget; past it, evaluations return budget-exhausted. */
  maxRequests?: number
}

export interface GenericProvider extends TriageProvider {
  requestsUsed(): number
}

const SYSTEM_PROMPT = [
  "You answer typed decision questions about the supplied state.",
  "Reply with ONLY a JSON object of the form {\"answers\": {...}}.",
  "For each question id in the user message, the answer object must be one of:",
  "{\"type\":\"noul\",\"noul\":<number 0..1>}",
  "{\"type\":\"choice\",\"choice\":<option name>,\"confidence\":<number 0..1>,\"probabilities\":{<option>:<number 0..1>}}",
  "{\"type\":\"score\",\"score\":<number>,\"confidence\":<number 0..1>,\"legend\":{\"<level index>\":<level text>},\"probabilities\":{\"<level index>\":<number 0..1>}}",
  "No prose outside the JSON object.",
].join("\n")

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

function messageContentOf(bodyRecord: Record<string, unknown> | null): unknown {
  const choices = bodyRecord?.["choices"]
  const first = Array.isArray(choices) ? choices[0] : undefined
  const message =
    typeof first === "object" && first !== null
      ? ((first as Record<string, unknown>)["message"] as Record<string, unknown> | undefined)
      : undefined
  return message?.["content"]
}

function buildGenericBody(model: string, request: EvaluationRequest) {
  return {
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      {
        role: "user",
        content: JSON.stringify({
          state: maskState(request.state),
          questions: maskQuestions(request.questions),
        }),
      },
    ],
  }
}

function genericHeaders(apiKey: string | undefined): Record<string, string> {
  return {
    "Content-Type": "application/json",
    ...(apiKey === undefined ? {} : { Authorization: `Bearer ${apiKey}` }),
  }
}

function answeredFromContent(
  content: string,
  questions: Record<string, Question>,
  bodyRecord: Record<string, unknown> | null,
  fallbackModel: string,
): TriageResult {
  let parsedContent: unknown
  try {
    parsedContent = JSON.parse(content) as unknown
  } catch {
    return { status: "unevaluated", reason: "bad-response", detail: "generic: content is not JSON" }
  }
  const contentRecord = bodyRecordOf(parsedContent)
  const answers =
    contentRecord === null ? null : parseAnswers(questions, contentRecord["answers"])
  if (answers === null) {
    return { status: "unevaluated", reason: "bad-response", detail: "generic: answers failed validation" }
  }
  const modelName =
    typeof bodyRecord?.["model"] === "string" ? bodyRecord["model"] : fallbackModel
  return { status: "answered", answers, model: modelName }
}

/**
 * Generic OpenAI-compatible chat-completions provider for self-hosted
 * models. The server is asked for the same answer shapes this package
 * uses everywhere; replies are validated exactly like Jev replies.
 * State, instructions and criteria are masked before sending.
 */
export function createGenericProvider(options: GenericProviderOptions): GenericProvider {
  const baseUrl = trimTrailingSlashes(options.baseUrl)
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
    id: "generic",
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
      const invalid = validateQuestions(request.questions)
      if (invalid !== null) {
        return { status: "unevaluated", reason: "invalid-question", detail: invalid }
      }
      if (used >= maxRequests) {
        return {
          status: "unevaluated",
          reason: "budget-exhausted",
          detail: `generic: local budget of ${maxRequests} requests exhausted`,
        }
      }
      used += 1
      const body = buildGenericBody(options.model, request)
      bytesSentTotal += new TextEncoder().encode(JSON.stringify(body)).length
      const result = await postJson({
        fetchFn,
        url: `${baseUrl}/chat/completions`,
        headers: genericHeaders(options.apiKey),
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
          detail: `generic: HTTP ${result.status}`,
        }
      }
      const bodyRecord = bodyRecordOf(result.body)
      const content = messageContentOf(bodyRecord)
      if (typeof content !== "string") {
        return { status: "unevaluated", reason: "bad-response", detail: "generic: no message content" }
      }
      return answeredFromContent(content, request.questions, bodyRecord, options.model)
    },
  }
}
