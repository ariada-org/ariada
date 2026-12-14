// SPDX-License-Identifier: EUPL-1.2
import { parseAnswers, validateQuestions } from "../http.js"
import type {
  Answer,
  EvaluationRequest,
  TriageProvider,
  TriageResult,
  UnevaluatedReason,
} from "../types.js"

export interface FixtureProviderOptions {
  /** Canned answers by question id. A missing id is an explicit bad-response. */
  answers?: Record<string, Answer>
  /** When set, every evaluation fails with this reason (error-path tests). */
  failWith?: UnevaluatedReason
  detail?: string
}

/**
 * Deterministic in-process provider for tests and host-side fakes.
 * Nothing leaves the process, so no masking is applied.
 */
export function createFixtureProvider(options: FixtureProviderOptions = {}): TriageProvider {
  return {
    id: "fixture",
    endpointHost: "in-process",
    trafficStats() {
      return { bytesSent: 0 }
    },
    async evaluate(request: EvaluationRequest): Promise<TriageResult> {
      const invalid = validateQuestions(request.questions)
      if (invalid !== null) {
        return { status: "unevaluated", reason: "invalid-question", detail: invalid }
      }
      if (options.failWith !== undefined) {
        return {
          status: "unevaluated",
          reason: options.failWith,
          ...(options.detail === undefined ? {} : { detail: options.detail }),
        }
      }
      const parsed = parseAnswers(request.questions, options.answers ?? {})
      if (parsed === null) {
        const missing = Object.keys(request.questions).find(
          (id) => options.answers?.[id] === undefined,
        )
        return {
          status: "unevaluated",
          reason: "bad-response",
          detail:
            missing === undefined
              ? "fixture answers failed validation"
              : `fixture: no answer for ${missing}`,
        }
      }
      return { status: "answered", answers: parsed, model: "fixture" }
    },
  }
}
