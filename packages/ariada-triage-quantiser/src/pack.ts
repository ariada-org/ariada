// SPDX-License-Identifier: EUPL-1.2
import type { Question } from "@ariada-org/semantic-triage"

import { estimateTokens, type Quantum } from "./quantise.js"

export const QUANTUM_SEPARATOR = "\n\n--- quantum ---\n"

const SEPARATOR = QUANTUM_SEPARATOR

/** One provider request: joined quantum texts plus one question per quantum. */
export interface PackedRequest {
  state: string
  /** Question ids are q0, q1, ... in quantumIndexes order. */
  questions: Record<string, Question>
  quantumIndexes: number[]
  tokenEstimate: number
  /** True when a single quantum alone exceeds the budget. */
  oversized: boolean
}

/**
 * Greedy packing: walk quanta in order, closing a request when the
 * next quantum would exceed the token budget. A quantum is never
 * split; one that alone exceeds the budget travels alone and is
 * flagged oversized instead of being silently dropped.
 */
export function packQuanta(
  quanta: readonly Quantum[],
  questionFor: (quantum: Quantum) => Question,
  maxTokens: number,
): PackedRequest[] {
  const packs: PackedRequest[] = []
  let texts: string[] = []
  let indexes: number[] = []
  let estimate = 0

  const flush = (oversized: boolean): void => {
    if (indexes.length === 0) return
    const questions: Record<string, Question> = {}
    for (const [position, quantumIndex] of indexes.entries()) {
      const quantum = quanta[quantumIndex]
      if (quantum !== undefined) {
        questions[`q${position}`] = questionFor(quantum)
      }
    }
    packs.push({
      state: texts.join(SEPARATOR),
      questions,
      quantumIndexes: [...indexes],
      tokenEstimate: estimate,
      oversized,
    })
    texts = []
    indexes = []
    estimate = 0
  }

  for (const [index, quantum] of quanta.entries()) {
    const separatorCost = indexes.length === 0 ? 0 : estimateTokens(SEPARATOR)
    if (indexes.length > 0 && estimate + separatorCost + quantum.tokenEstimate > maxTokens) {
      flush(false)
    }
    const cost =
      indexes.length === 0
        ? quantum.tokenEstimate
        : estimateTokens(SEPARATOR) + quantum.tokenEstimate
    texts.push(quantum.text)
    indexes.push(index)
    estimate += cost
    if (estimate > maxTokens) {
      flush(true)
    }
  }
  flush(false)
  return packs
}
