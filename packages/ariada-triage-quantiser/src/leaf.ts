// SPDX-License-Identifier: EUPL-1.2
import {
  SemanticUnevaluatedError,
  type SemanticEvaluator,
  type SemanticHit,
  type SemanticRequest,
} from "@ariada-org/content-policy"
import type { TriageProvider } from "@ariada-org/semantic-triage"

export interface ClassifierLeafOptions {
  /**
   * Probability-of-violation cut. Default 0.5. The rule prompt is
   * phrased as a statement to detect ("contains a competitor name");
   * hits fire at or above the threshold.
   */
  threshold?: number
  /** Optional noul criteria clarifying the yes/no boundary. */
  criteria?: { true?: string; false?: string }
}

/**
 * A semantic leaf backed by a calibrated classifier provider: one
 * yes/no question per snippet and rule, no free-text generation.
 * A hit reports the snippet's first non-empty line as the matched
 * text at line 1 (the recursive evaluator remaps it to the
 * document line). Every unanswered request throws
 * SemanticUnevaluatedError, which the evaluator records in its
 * unevaluated list — a partial run is never silently clean.
 */
export function createClassifierLeaf(
  provider: TriageProvider,
  options: ClassifierLeafOptions = {},
): SemanticEvaluator {
  const threshold = options.threshold ?? 0.5
  return {
    async evaluate(req: SemanticRequest): Promise<SemanticHit[]> {
      const result = await provider.evaluate({
        state: req.content,
        questions: {
          q: {
            type: "noul",
            instructions: req.rule.prompt,
            ...(options.criteria === undefined ? {} : { criteria: options.criteria }),
          },
        },
      })
      if (result.status === "unevaluated") {
        throw new SemanticUnevaluatedError(result.reason, result.detail)
      }
      const answer = result.answers["q"]
      if (answer === undefined || answer.type !== "noul") {
        throw new SemanticUnevaluatedError(
          "bad-response",
          "provider answered without a noul",
        )
      }
      if (answer.noul < threshold) {
        return []
      }
      const firstLine =
        req.content
          .split("\n")
          .find((line) => line.trim() !== "")
          ?.trim()
          .slice(0, 200) ?? ""
      return [
        {
          matchedText: firstLine,
          line: 1,
          reason: `classifier probability ${answer.noul.toFixed(2)} (provider ${provider.id})`,
        },
      ]
    },
  }
}
