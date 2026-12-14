// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it, vi } from "vitest"

import {
  createGenericProvider,
  type FetchLike,
  type TriageResult,
} from "../src/index.js"

function reasonOf(result: TriageResult): string {
  return result.status === "unevaluated" ? result.reason : "answered"
}

describe("generic provider", () => {
  it("parses chat-completion JSON answers and masks the request", async () => {
    const calls: { url: string; body: string; headers: Record<string, string> }[] = []
    const fetchFn: FetchLike = vi.fn(async (url, init) => {
      calls.push({ url, body: init.body, headers: init.headers })
      return {
        status: 200,
        json: async () => ({
          model: "selfhosted-7b",
          choices: [
            {
              message: {
                content: JSON.stringify({
                  answers: { q: { type: "noul", noul: 0.42 } },
                }),
              },
            },
          ],
        }),
      }
    })
    const provider = createGenericProvider({
      baseUrl: "https://llm.internal.example/v1/",
      model: "selfhosted-7b",
      fetchFn,
    })
    const result = await provider.evaluate({
      state: "ticket from bob@example.org about +49 30 901 820",
      questions: { q: { type: "noul", instructions: "Is it urgent?" } },
    })
    expect(result).toEqual({
      status: "answered",
      answers: { q: { type: "noul", noul: 0.42 } },
      model: "selfhosted-7b",
    })
    expect(calls[0]?.url).toBe("https://llm.internal.example/v1/chat/completions")
    expect(calls[0]?.headers["Authorization"]).toBeUndefined()
    const sentBody = calls[0]?.body ?? ""
    expect(sentBody).not.toContain("bob@example.org")
    expect(sentBody).not.toContain("+49 30 901 820")
    expect(provider.endpointHost).toBe("llm.internal.example")
    expect(provider.trafficStats?.().bytesSent).toBeGreaterThan(0)
  })

  it("non-JSON content is bad-response", async () => {
    const fetchFn: FetchLike = vi.fn(async () => ({
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "probably urgent, hard to say" } }],
      }),
    }))
    const provider = createGenericProvider({ baseUrl: "https://llm.internal.example/v1", model: "m", fetchFn })
    const result = await provider.evaluate({
      state: "x",
      questions: { q: { type: "noul" } },
    })
    expect(reasonOf(result)).toBe("bad-response")
  })

  it("401 maps to unauthorized when a key is configured", async () => {
    const fetchFn: FetchLike = vi.fn(async () => ({ status: 401, json: async () => ({}) }))
    const provider = createGenericProvider({
      apiKey: "bad",
      baseUrl: "https://llm.internal.example/v1",
      model: "m",
      fetchFn,
    })
    const result = await provider.evaluate({ state: "x", questions: { q: { type: "noul" } } })
    expect(reasonOf(result)).toBe("unauthorized")
  })
})
