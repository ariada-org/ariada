// SPDX-License-Identifier: EUPL-1.2
import type {
  Answer,
  Question,
  TriageProvider,
  TriageResult,
} from "@ariada-org/semantic-triage"

import { MemoryQuantumCache, type QuantumCache } from "./cache.js"
import type { Quantum } from "./quantise.js"
import { evaluateQuanta, quantumResultKey } from "./run.js"

/**
 * Uncertainty band for noul probabilities: answers inside
 * [low, high] are escalated. For choice/score answers the band
 * width derives the confidence threshold (see CascadeOptions).
 */
export interface CascadeBand {
  low: number
  high: number
}

export interface CascadeOptions {
  /** Answers every quantum first; nothing leaves the machine here. */
  local: TriageProvider
  /** Only consulted for uncertain answers, and only when enabled. */
  hosted?: TriageProvider
  /** Noul uncertainty band. Default { low: 0.4, high: 0.6 }. */
  band?: CascadeBand
  /**
   * Choice/score escalation cut on confidence. Default:
   * 1 - (band.high - band.low).
   */
  confidenceThreshold?: number
  /** Shared answer cache (keys include model versions). Default in-memory. */
  cache?: QuantumCache
  localModelVersion: string
  hostedModelVersion?: string
  maxTokensPerRequest?: number
}

export interface CascadeReport {
  totalQuanta: number
  locallyAnswered: number
  /** Quanta actually sent to the hosted provider. */
  escalated: number
  hostedAnswered: number
  /** Uncertain quanta kept on the local answer (no hosted configured). */
  uncertainKeptLocal: number
  /** Escalated quanta whose hosted answer failed; local answer stands. */
  hostedFailedKeptLocal: number
  /** Share of quanta that left the machine: escalated / total. */
  shareLeftMachine: number
  unevaluated: number
}

export interface CascadeResult {
  results: Map<string, TriageResult>
  report: CascadeReport
}

function isUncertain(
  answer: Answer,
  band: CascadeBand,
  confidenceThreshold: number,
): boolean {
  if (answer.type === "noul") {
    return answer.noul >= band.low && answer.noul <= band.high
  }
  return answer.confidence < confidenceThreshold
}

/**
 * Local-first cascade: the local provider answers every quantum;
 * only answers inside the uncertainty band are escalated to the
 * hosted provider, and only when one is configured. Escalated
 * quanta whose hosted answer fails keep the local answer (the
 * failure is counted in the report, never silent). The share of
 * quanta that left the machine is reported on every run.
 */
export async function evaluateCascade(
  quanta: readonly Quantum[],
  questionFor: (quantum: Quantum) => Question,
  options: CascadeOptions,
): Promise<CascadeResult> {
  const band = options.band ?? { low: 0.4, high: 0.6 }
  const confidenceThreshold =
    options.confidenceThreshold ?? 1 - (band.high - band.low)
  const cache = options.cache ?? new MemoryQuantumCache()

  const localResults = await evaluateQuanta({
    quanta,
    questionFor,
    provider: options.local,
    cache,
    modelVersion: options.localModelVersion,
    ...(options.maxTokensPerRequest === undefined
      ? {}
      : { maxTokensPerRequest: options.maxTokensPerRequest }),
  })
  const results = new Map(localResults)

  const uncertain = quanta.filter((quantum) => {
    const local = localResults.get(quantumResultKey(quantum))
    if (local === undefined || local.status !== "answered") return false
    const answer = local.answers["q"]
    return answer !== undefined && isUncertain(answer, band, confidenceThreshold)
  })

  let hostedAnswered = 0
  let hostedFailedKeptLocal = 0
  if (options.hosted !== undefined && uncertain.length > 0) {
    const hostedResults = await evaluateQuanta({
      quanta: uncertain,
      questionFor,
      provider: options.hosted,
      cache,
      modelVersion: options.hostedModelVersion ?? "hosted",
      ...(options.maxTokensPerRequest === undefined
        ? {}
        : { maxTokensPerRequest: options.maxTokensPerRequest }),
    })
    for (const quantum of uncertain) {
      const hostedResult = hostedResults.get(quantumResultKey(quantum))
      if (hostedResult !== undefined && hostedResult.status === "answered") {
        results.set(quantumResultKey(quantum), hostedResult)
        hostedAnswered += 1
      } else {
        hostedFailedKeptLocal += 1
      }
    }
  }

  const locallyAnswered = [...localResults.values()].filter(
    (result) => result.status === "answered",
  ).length
  const escalated = options.hosted === undefined ? 0 : uncertain.length
  const report: CascadeReport = {
    totalQuanta: quanta.length,
    locallyAnswered,
    escalated,
    hostedAnswered,
    uncertainKeptLocal: options.hosted === undefined ? uncertain.length : 0,
    hostedFailedKeptLocal,
    shareLeftMachine: quanta.length === 0 ? 0 : escalated / quanta.length,
    unevaluated: [...results.values()].filter((result) => result.status === "unevaluated").length,
  }
  return { results, report }
}
