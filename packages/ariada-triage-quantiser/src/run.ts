// SPDX-License-Identifier: EUPL-1.2
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.
import type { Question, TriageProvider, TriageResult } from "@ariada-org/semantic-triage"

import { quantumCacheKey, type QuantumCache } from "./cache.js"
import { maskSecrets } from "./mask-secrets.js"
import { packQuanta, type PackedRequest } from "./pack.js"
import type { Quantum } from "./quantise.js"

export interface EvaluateQuantaInput {
  quanta: readonly Quantum[]
  questionFor: (quantum: Quantum) => Question
  provider: TriageProvider
  cache: QuantumCache
  /** Part of every cache key; bump when the model or prompt changes. */
  modelVersion: string
  /** Token budget per packed request. Default 8000. */
  maxTokensPerRequest?: number
}

export function quantumResultKey(quantum: Quantum): string {
  return `${quantum.nodeId}|${quantum.ruleId}`
}

interface QuantumMiss {
  quantum: Quantum
  key: string
  question: Question
}

type CacheLookup =
  | { hit: true; result: TriageResult }
  | { hit: false }

function lookupCached(cached: string | undefined): CacheLookup {
  if (cached === undefined) return { hit: false }
  try {
    return { hit: true, result: JSON.parse(cached) as TriageResult }
  } catch {
    // Corrupt cache entry: treat as a miss and overwrite below.
    return { hit: false }
  }
}

async function collectMisses(
  input: EvaluateQuantaInput,
  results: Map<string, TriageResult>,
): Promise<QuantumMiss[]> {
  const misses: QuantumMiss[] = []
  for (const quantum of input.quanta) {
    const question = input.questionFor(quantum)
    const key = quantumCacheKey({
      text: quantum.text,
      questionSchema: JSON.stringify(question),
      modelVersion: input.modelVersion,
    })
    const lookup = lookupCached(await input.cache.get(key))
    if (lookup.hit) {
      results.set(quantumResultKey(quantum), lookup.result)
      continue
    }
    misses.push({ quantum, key, question })
  }
  return misses
}

function perQuantumResult(evaluated: TriageResult, position: number): TriageResult {
  if (evaluated.status === "unevaluated") {
    return evaluated
  }
  const answer = evaluated.answers[`q${position}`]
  if (answer === undefined) {
    return {
      status: "unevaluated",
      reason: "bad-response",
      detail: "provider answer missing for packed question",
    }
  }
  return { status: "answered", answers: { q: answer }, model: evaluated.model }
}

async function cachePackResults(
  cache: QuantumCache,
  misses: readonly QuantumMiss[],
  pack: PackedRequest,
  evaluated: TriageResult,
  results: Map<string, TriageResult>,
): Promise<void> {
  for (const [position, missIndex] of pack.quantumIndexes.entries()) {
    const miss = misses[missIndex]
    if (miss === undefined) continue
    const perQuantum = perQuantumResult(evaluated, position)
    results.set(quantumResultKey(miss.quantum), perQuantum)
    await cache.set(miss.key, JSON.stringify(perQuantum))
  }
}

async function evaluatePack(
  input: EvaluateQuantaInput,
  misses: readonly QuantumMiss[],
  pack: PackedRequest,
  results: Map<string, TriageResult>,
): Promise<void> {
  // Defense in depth: quantiseNode already masks, but the runner is
  // the last exit point — mask again so no caller-built quantum can
  // leak a secret-shaped string even if it bypassed quantiseNode.
  const evaluated = await input.provider.evaluate({
    state: maskSecrets(pack.state),
    questions: pack.questions,
  })
  await cachePackResults(input.cache, misses, pack, evaluated, results)
}

/**
 * Evaluate quanta through a provider with content-addressed caching.
 * Cache hits are filtered out before packing, so a second run over
 * an unchanged tree makes zero provider requests. Misses are packed
 * under the token budget and sent together; each quantum's answer
 * is extracted by its packed question id and cached individually.
 * Results are keyed by `${nodeId}|${ruleId}`.
 */
export async function evaluateQuanta(
  input: EvaluateQuantaInput,
): Promise<Map<string, TriageResult>> {
  const results = new Map<string, TriageResult>()
  const misses = await collectMisses(input, results)
  if (misses.length === 0) {
    return results
  }

  const packs = packQuanta(
    misses.map((miss) => miss.quantum),
    (quantum) => input.questionFor(quantum),
    input.maxTokensPerRequest ?? 8000,
  )
  for (const pack of packs) {
    await evaluatePack(input, misses, pack, results)
  }
  return results
}
