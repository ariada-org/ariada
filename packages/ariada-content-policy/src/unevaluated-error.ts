// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

/**
 * Thrown by a semantic leaf that could not judge a snippet (no key,
 * rate limited, timed out, budget spent downstream, malformed
 * reply). The recursive evaluator records it in the unevaluated
 * list instead of treating the snippet as clean — a leaf that
 * cannot answer must never look like a leaf that answered "fine".
 */
export class SemanticUnevaluatedError extends Error {
  readonly reason: string
  readonly detail: string | undefined

  constructor(reason: string, detail?: string) {
    super(
      detail === undefined
        ? `semantic evaluation unevaluated: ${reason}`
        : `semantic evaluation unevaluated: ${reason} — ${detail}`,
    )
    this.name = 'SemanticUnevaluatedError'
    this.reason = reason
    this.detail = detail
  }
}
