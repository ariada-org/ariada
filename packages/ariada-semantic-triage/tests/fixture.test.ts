// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from "vitest"

import { createFixtureProvider } from "../src/index.js"

describe("fixture provider", () => {
  it("answers from the canned map", async () => {
    const provider = createFixtureProvider({
      answers: { q: { type: "noul", noul: 0.25 } },
    })
    const result = await provider.evaluate({
      state: "anything",
      questions: { q: { type: "noul", instructions: "Is it billing?" } },
    })
    expect(result).toEqual({
      status: "answered",
      answers: { q: { type: "noul", noul: 0.25 } },
      model: "fixture",
    })
  })

  it("missing canned answer is an explicit bad-response, never a default", async () => {
    const provider = createFixtureProvider({ answers: {} })
    const result = await provider.evaluate({
      state: "anything",
      questions: { q: { type: "noul" } },
    })
    expect(result.status).toBe("unevaluated")
    if (result.status === "unevaluated") {
      expect(result.reason).toBe("bad-response")
      expect(result.detail).toContain("q")
    }
  })

  it("failWith simulates every error path without a network", async () => {
    const provider = createFixtureProvider({ failWith: "rate-limited" })
    const result = await provider.evaluate({
      state: "anything",
      questions: { q: { type: "noul" } },
    })
    expect(result).toEqual({ status: "unevaluated", reason: "rate-limited" })
  })

  it("malformed canned answer is a bad-response", async () => {
    const provider = createFixtureProvider({
      answers: { q: { type: "noul", noul: 1.4 } },
    })
    const result = await provider.evaluate({
      state: "anything",
      questions: { q: { type: "noul" } },
    })
    expect(result.status).toBe("unevaluated")
    if (result.status === "unevaluated") {
      expect(result.reason).toBe("bad-response")
    }
  })

  it("invalid question (choice without options) is invalid-question", async () => {
    const provider = createFixtureProvider()
    const result = await provider.evaluate({
      state: "anything",
      questions: { q: { type: "choice", criteria: {} } },
    })
    expect(result.status).toBe("unevaluated")
    if (result.status === "unevaluated") {
      expect(result.reason).toBe("invalid-question")
    }
  })
})
