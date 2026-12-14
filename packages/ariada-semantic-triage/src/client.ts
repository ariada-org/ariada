// SPDX-License-Identifier: EUPL-1.2
import type {
  EvaluationRequest,
  NoulCriteria,
  Question,
  TriageProvider,
  TriageResult,
  TriageState,
} from "./types.js"

type NoulQuestionInput = Omit<Extract<Question, { type: "noul" }>, "type">
type ChoiceQuestionInput = Omit<Extract<Question, { type: "choice" }>, "type">
type ScoreQuestionInput = Omit<Extract<Question, { type: "score" }>, "type">

export interface TriageClient {
  evaluate(request: EvaluationRequest): Promise<TriageResult>
  noul(
    state: TriageState,
    question: NoulQuestionInput,
  ): Promise<TriageResult>
  choice(
    state: TriageState,
    question: ChoiceQuestionInput,
  ): Promise<TriageResult>
  score(
    state: TriageState,
    question: ScoreQuestionInput,
  ): Promise<TriageResult>
}

/**
 * Convenience wrappers over a provider. Single-question calls use
 * the id "q" in the answers record. Every call returns the full
 * TriageResult: answered with answers, or unevaluated with a reason.
 */
export function createTriage(provider: TriageProvider): TriageClient {
  const single = (
    state: TriageState,
    question: Question,
  ): Promise<TriageResult> =>
    provider.evaluate({ state, questions: { q: question } })
  return {
    evaluate: (request) => provider.evaluate(request),
    noul: (state, question) => single(state, { type: "noul", ...question }),
    choice: (state, question) => single(state, { type: "choice", ...question }),
    score: (state, question) => single(state, { type: "score", ...question }),
  }
}

export type { NoulCriteria }
