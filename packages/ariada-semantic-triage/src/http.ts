// SPDX-License-Identifier: EUPL-1.2
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.
import type { Answer, Question, UnevaluatedReason } from "./types.js"

/** Minimal structural subset of the fetch Response this package needs. */
export interface FetchResponseLike {
  status: number
  json(): Promise<unknown>
  headers?: { get(name: string): string | null }
}

/** Parse a Retry-After header (delta-seconds or HTTP-date) into ms. */
export function parseRetryAfter(headers: FetchResponseLike["headers"]): number | undefined {
  const raw = headers?.get("retry-after")?.trim()
  if (raw === undefined || raw === "") return undefined
  if (/^\d+$/.test(raw)) {
    return Number.parseInt(raw, 10) * 1000
  }
  const dateMs = Date.parse(raw)
  if (Number.isNaN(dateMs)) return undefined
  return Math.max(0, dateMs - Date.now())
}

export interface FetchInitLike {
  method: string
  headers: Record<string, string>
  body: string
  signal: AbortSignal
}

/** Injectable fetch so tests never touch the network. Defaults to global fetch. */
export type FetchLike = (url: string, init: FetchInitLike) => Promise<FetchResponseLike>

export function defaultFetch(): FetchLike {
  return (url, init) => fetch(url, init) as Promise<FetchResponseLike>
}

/** HTTP status to unevaluated reason, per the Jev API error table. */
export function statusToReason(status: number): UnevaluatedReason {
  if (status === 401) return "unauthorized"
  if (status === 400 || status === 422) return "invalid-request"
  if (status === 429) return "rate-limited"
  if (status === 529) return "overloaded"
  return "network-error"
}

export type PostJsonResult =
  | { kind: "response"; status: number; body: unknown; retryAfterMs?: number }
  | { kind: "failure"; reason: UnevaluatedReason; detail: string }

export async function postJson(input: {
  fetchFn: FetchLike
  url: string
  headers: Record<string, string>
  body: unknown
  timeoutMs: number
}): Promise<PostJsonResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), input.timeoutMs)
  try {
    const response = await input.fetchFn(input.url, {
      method: "POST",
      headers: input.headers,
      body: JSON.stringify(input.body),
      signal: controller.signal,
    })
    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      body = null
    }
    const retryAfterMs = parseRetryAfter(response.headers)
    return {
      kind: "response",
      status: response.status,
      body,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    }
  } catch (error) {
    const name = error instanceof Error ? error.name : ""
    if (name === "AbortError") {
      return { kind: "failure", reason: "timeout", detail: `exceeded ${input.timeoutMs}ms` }
    }
    return {
      kind: "failure",
      reason: "network-error",
      detail: error instanceof Error ? error.message : String(error),
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Client-side question validation. Returns a detail string when a
 * question cannot be sent profitably, or null when it can. Mirrors
 * the documented Jev schema bounds (choice 1..255 options, score
 * 1..10 levels); runtime type checks guard plain-JS callers.
 */
function validateChoiceCriteria(
  id: string,
  criteria: Record<string, string | null>,
): string | null {
  const keys = Object.keys(criteria ?? {})
  if (keys.length < 1 || keys.length > 255) {
    return `question ${id}: choice criteria must hold 1..255 options`
  }
  return null
}

function validateScoreCriteria(id: string, criteria: string[]): string | null {
  if (!Array.isArray(criteria) || criteria.length < 1 || criteria.length > 10) {
    return `question ${id}: score criteria must hold 1..10 levels`
  }
  return null
}

function validateQuestion(id: string, question: Question): string | null {
  if (typeof question !== "object" || question === null) {
    return `question ${id}: not an object`
  }
  if (
    question.instructions !== undefined &&
    typeof question.instructions !== "string"
  ) {
    return `question ${id}: instructions must be a string`
  }
  if (question.type === "choice") {
    return validateChoiceCriteria(id, question.criteria)
  }
  if (question.type === "score") {
    return validateScoreCriteria(id, question.criteria)
  }
  if (question.type !== "noul") {
    return `question ${id}: unknown type`
  }
  return null
}

export function validateQuestions(questions: Record<string, Question>): string | null {
  const entries = Object.entries(questions)
  if (entries.length === 0) {
    return "at least one question is required"
  }
  for (const [id, question] of entries) {
    const invalid = validateQuestion(id, question)
    if (invalid !== null) {
      return invalid
    }
  }
  return null
}

function isProbability(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

/**
 * Strictly parse a provider answers object against the questions that
 * were asked. Returns null on any mismatch — callers map that to a
 * `bad-response` unevaluated result instead of trusting partial data.
 */
function parseNoulAnswer(raw: Record<string, unknown>): Answer | null {
  const noul = raw["noul"]
  return isProbability(noul) ? { type: "noul", noul } : null
}

function parseChoiceAnswer(
  raw: Record<string, unknown>,
  criteria: Record<string, string | null>,
): Answer | null {
  const choice = raw["choice"]
  const confidence = raw["confidence"]
  const probabilities = asRecord(raw["probabilities"])
  if (typeof choice !== "string" || !(choice in criteria)) return null
  if (!isProbability(confidence) || probabilities === null) return null
  const clean: Record<string, number> = {}
  for (const option of Object.keys(criteria)) {
    const value = probabilities[option]
    if (!isProbability(value)) return null
    clean[option] = value
  }
  return { type: "choice", choice, confidence, probabilities: clean }
}

function parseScoreAnswer(raw: Record<string, unknown>, levels: number): Answer | null {
  const score = raw["score"]
  const confidence = raw["confidence"]
  const legend = asRecord(raw["legend"])
  const probabilities = asRecord(raw["probabilities"])
  if (typeof score !== "number" || !Number.isFinite(score)) return null
  if (score < 0 || score > levels - 1) return null
  if (!isProbability(confidence) || legend === null || probabilities === null) return null
  const cleanLegend: Record<string, string> = {}
  const cleanProbabilities: Record<string, number> = {}
  for (let index = 0; index < levels; index += 1) {
    const key = String(index)
    const legendValue = legend[key]
    const probabilityValue = probabilities[key]
    if (typeof legendValue !== "string" || !isProbability(probabilityValue)) return null
    cleanLegend[key] = legendValue
    cleanProbabilities[key] = probabilityValue
  }
  return {
    type: "score",
    score,
    confidence,
    legend: cleanLegend,
    probabilities: cleanProbabilities,
  }
}

export function parseAnswers(
  questions: Record<string, Question>,
  rawAnswers: unknown,
): Record<string, Answer> | null {
  const answersRecord = asRecord(rawAnswers)
  if (answersRecord === null) {
    return null
  }
  const parsed: Record<string, Answer> = {}
  for (const [id, question] of Object.entries(questions)) {
    const raw = asRecord(answersRecord[id])
    if (raw === null || raw["type"] !== question.type) {
      return null
    }
    const answer =
      question.type === "noul"
        ? parseNoulAnswer(raw)
        : question.type === "choice"
          ? parseChoiceAnswer(raw, question.criteria)
          : parseScoreAnswer(raw, question.criteria.length)
    if (answer === null) {
      return null
    }
    parsed[id] = answer
  }
  return parsed
}
