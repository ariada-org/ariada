// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from "vitest"

import { createFixtureProvider, createTriage } from "../src/index.js"

describe("createTriage wrappers", () => {
  it("noul/choice/score ask one question under id q", async () => {
    const triage = createTriage(
      createFixtureProvider({
        answers: {
          q: {
            type: "choice",
            choice: "calm",
            confidence: 0.8,
            probabilities: { angry: 0.2, calm: 0.8 },
          },
        },
      }),
    )
    const choiceResult = await triage.choice("a polite note", {
      instructions: "tone?",
      criteria: { angry: "upset", calm: "neutral" },
    })
    expect(choiceResult.status).toBe("answered")
    if (choiceResult.status === "answered") {
      expect(choiceResult.answers["q"]).toEqual({
        type: "choice",
        choice: "calm",
        confidence: 0.8,
        probabilities: { angry: 0.2, calm: 0.8 },
      })
    }

    const noulTriage = createTriage(
      createFixtureProvider({ answers: { q: { type: "noul", noul: 0.25 } } }),
    )
    const noulResult = await noulTriage.noul("anything", { instructions: "Is it billing?" })
    expect(noulResult.status).toBe("answered")
    if (noulResult.status === "answered") {
      expect(noulResult.answers["q"]).toEqual({ type: "noul", noul: 0.25 })
    }
  })

  it("unevaluated propagates with its reason, never a default answer", async () => {
    const triage = createTriage(createFixtureProvider({ failWith: "timeout" }))
    const result = await triage.score("anything", { criteria: ["low", "high"] })
    expect(result).toEqual({ status: "unevaluated", reason: "timeout" })
  })
})
