// SPDX-License-Identifier: EUPL-1.2
import {
  SemanticUnevaluatedError,
  createRecursiveEvaluator,
  evaluateContentAsync,
  promptProfile,
  type SemanticRequest,
} from "@ariada-org/content-policy"
import {
  createFixtureProvider,
  type TriageProvider,
  type UnevaluatedReason,
} from "@ariada-org/semantic-triage"
import { describe, expect, it } from "vitest"

import { createClassifierLeaf } from "../src/index.js"

const REQ: SemanticRequest = {
  content: "first line here\nsecond line\n",
  rule: { id: "instruction", prompt: "Contains a competitor name", category: "prompt-policy", action: "fail" },
}

describe("createClassifierLeaf", () => {
  it("hit at/above threshold carries probability, first line and line 1", async () => {
    const leaf = createClassifierLeaf(
      createFixtureProvider({ answers: { q: { type: "noul", noul: 0.9 } } }),
    )
    const hits = await leaf.evaluate(REQ)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.line).toBe(1)
    expect(hits[0]?.matchedText).toBe("first line here")
    expect(hits[0]?.reason).toContain("0.90")
  })

  it("below threshold: no hits", async () => {
    const leaf = createClassifierLeaf(
      createFixtureProvider({ answers: { q: { type: "noul", noul: 0.1 } } }),
    )
    expect(await leaf.evaluate(REQ)).toEqual([])
  })

  it("threshold option moves the cut", async () => {
    const provider = createFixtureProvider({ answers: { q: { type: "noul", noul: 0.6 } } })
    expect(await createClassifierLeaf(provider).evaluate(REQ)).toHaveLength(1)
    expect(
      await createClassifierLeaf(provider, { threshold: 0.7 }).evaluate(REQ),
    ).toEqual([])
  })

  it.each([
    "no-key",
    "unauthorized",
    "invalid-request",
    "invalid-question",
    "rate-limited",
    "overloaded",
    "timeout",
    "budget-exhausted",
    "network-error",
    "bad-response",
  ] satisfies UnevaluatedReason[])(
    "provider unevaluated (%s) throws SemanticUnevaluatedError with that reason",
    async (reason) => {
      const leaf = createClassifierLeaf(createFixtureProvider({ failWith: reason }))
      const failure = await leaf.evaluate(REQ).then(
        () => null,
        (error: unknown) => error,
      )
      expect(failure).toBeInstanceOf(SemanticUnevaluatedError)
      expect((failure as SemanticUnevaluatedError).reason).toBe(reason)
    },
  )

  it("answered-without-noul is a bad-response unevaluated error", async () => {
    const odd: TriageProvider = {
      id: "odd",
      async evaluate() {
        return { status: "answered", answers: {}, model: "odd-1" }
      },
    }
    const failure = await createClassifierLeaf(odd).evaluate(REQ).then(
      () => null,
      (error: unknown) => error,
    )
    expect(failure).toBeInstanceOf(SemanticUnevaluatedError)
    expect((failure as SemanticUnevaluatedError).reason).toBe("bad-response")
  })

  it("run summary via recursive evaluator: chunks, calls, unevaluated count", async () => {
    const leaf = createClassifierLeaf(createFixtureProvider({ failWith: "rate-limited" }))
    const evaluator = createRecursiveEvaluator({ leaf, maxLeafChars: 40 })
    const content = `${"alpha beta gamma delta epsilon zeta\n".repeat(4)}${"second block here now\n".repeat(4)}`
    const result = await evaluator.evaluateWithBudget({
      content,
      rule: { id: "instruction", prompt: "Flag X", category: "prompt-policy", action: "fail" },
    })
    expect(result.metrics.chunks).toBeGreaterThan(1)
    expect(result.metrics.leafCalls).toBe(result.metrics.chunks)
    expect(result.metrics.unevaluatedSnippets).toBe(result.metrics.chunks)
    expect(result.unevaluatedReasons?.every((entry) => entry.reason === "rate-limited")).toBe(true)
  })

  it("end to end: decision carries the unevaluated reason, never a silent pass", async () => {
    const { profile, pack } = promptProfile("leaf-e2e", "test-surface", "Contains a competitor name")
    const leaf = createClassifierLeaf(createFixtureProvider({ failWith: "timeout" }))
    const decision = await evaluateContentAsync(
      "hello world\nsecond line\n",
      profile,
      [pack],
      leaf,
    )
    expect(decision.findings).toHaveLength(0)
    expect(decision.unevaluated).toHaveLength(1)
    expect(decision.unevaluated?.[0]?.reason).toContain("timeout")
  })

  it("end to end: answered hit becomes a semantic finding", async () => {
    const { profile, pack } = promptProfile("leaf-e2e", "test-surface", "Contains a competitor name")
    const leaf = createClassifierLeaf(
      createFixtureProvider({ answers: { q: { type: "noul", noul: 0.85 } } }),
    )
    const decision = await evaluateContentAsync(
      "Acme competitor mentioned\nsecond line\n",
      profile,
      [pack],
      leaf,
    )
    expect(decision.findings).toHaveLength(1)
    expect(decision.findings[0]?.tier).toBe("semantic")
    expect(decision.findings[0]?.reason).toContain("0.85")
    expect(decision.unevaluated).toBeUndefined()
  })
})
