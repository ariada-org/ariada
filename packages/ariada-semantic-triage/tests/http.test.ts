// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from "vitest"

import { parseRetryAfter, type FetchResponseLike } from "../src/index.js"

function headersWith(value: string | null): FetchResponseLike["headers"] {
  return {
    get: (name: string) => (name === "retry-after" ? value : null),
  }
}

describe("parseRetryAfter", () => {
  it("delta-seconds become milliseconds", () => {
    expect(parseRetryAfter(headersWith("42"))).toBe(42000)
    expect(parseRetryAfter(headersWith("0"))).toBe(0)
    expect(parseRetryAfter(headersWith(" 7 "))).toBe(7000)
  })

  it("HTTP-date becomes the remaining milliseconds", () => {
    const date = new Date(Date.now() + 30000).toUTCString()
    const parsed = parseRetryAfter(headersWith(date))
    expect(parsed).toBeGreaterThan(20000)
    expect(parsed).toBeLessThanOrEqual(30000)
  })

  it("missing or garbage headers are unknown, never guessed", () => {
    expect(parseRetryAfter(undefined)).toBeUndefined()
    expect(parseRetryAfter(headersWith(null))).toBeUndefined()
    expect(parseRetryAfter(headersWith(""))).toBeUndefined()
    expect(parseRetryAfter(headersWith("soon"))).toBeUndefined()
  })
})
