// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from "vitest"

import { maskQuestion, maskState, maskText } from "../src/index.js"

describe("maskText", () => {
  it("masks e-mail addresses", () => {
    expect(maskText("write to anna.example+tag@mail.example.org please")).toBe(
      "write to [email] please",
    )
  })

  it("masks an address after a long %-run in the local part", () => {
    expect(maskText(`${"%".repeat(10_000)}@b.example`)).toBe("[email]")
    const percentRun = "%".repeat(10_000)
    expect(maskText(percentRun)).toBe(percentRun)
  })

  it("leaves a@ plus a long letter run without a dot unmasked", () => {
    const input = `a@${"a".repeat(10_000)}!`
    expect(maskText(input)).toBe(input)
  })

  it("leaves a@ plus a long dotted run without a valid final label unmasked", () => {
    const input = `a@${"a.".repeat(5_000)}!`
    expect(maskText(input)).toBe(input)
  })

  it("masks a@ plus a long dotted run ending in a valid label, excluding punctuation", () => {
    expect(maskText(`a@${"a.".repeat(5_000)}example`)).toBe("[email]")
    expect(maskText(`a@${"a".repeat(10_000)}.example!`)).toBe("[email]!")
  })

  it("masks international phone numbers", () => {
    expect(maskText("call +49 30 901 820 today")).toBe("call [phone] today")
  })

  it("masks locally grouped phone numbers", () => {
    expect(maskText("call (030) 901 820 today")).toBe("call [phone] today")
  })

  it("leaves ISO dates and short numbers alone", () => {
    expect(maskText("release 2026-12-11, order 12345")).toBe("release 2026-12-11, order 12345")
  })
})

describe("maskState", () => {
  it("masks deeply in objects and arrays, keys untouched", () => {
    const masked = maskState({
      user: { email: "a@b.example", phones: ["+49 30 901 820"] },
      note: "no secrets here",
      count: 42,
    })
    expect(masked).toEqual({
      user: { email: "[email]", phones: ["[phone]"] },
      note: "no secrets here",
      count: 42,
    })
  })
})

describe("maskQuestion", () => {
  it("masks instructions and criteria descriptions, null stays null", () => {
    const masked = maskQuestion({
      type: "choice",
      instructions: "route this ticket from x@y.example",
      criteria: { billing: "call +49 30 901 820", other: null },
    })
    expect(masked).toEqual({
      type: "choice",
      instructions: "route this ticket from [email]",
      criteria: { billing: "call [phone]", other: null },
    })
  })

  it("masks noul criteria and score levels", () => {
    expect(
      maskQuestion({
        type: "noul",
        criteria: { true: "mentions a@b.example", false: "does not" },
      }),
    ).toEqual({
      type: "noul",
      criteria: { true: "mentions [email]", false: "does not" },
    })
    expect(maskQuestion({ type: "score", criteria: ["low +49 30 901 820", "high"] })).toEqual({
      type: "score",
      criteria: ["low [phone]", "high"],
    })
  })
})
