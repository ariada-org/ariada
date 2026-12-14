// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it, vi } from "vitest"

import {
  createJevProvider,
  type FetchLike,
  type TriageResult,
} from "../src/index.js"

const STATE = "charged twice: anna@example.org, call +49 30 901 820"
const QUESTIONS = {
  billing: { type: "noul" as const, instructions: "Is this about billing?" },
  tone: {
    type: "choice" as const,
    instructions: "What is the tone?",
    criteria: { angry: "upset", calm: "neutral" },
  },
  urgency: {
    type: "score" as const,
    instructions: "How urgent?",
    criteria: ["can wait", "this week", "today"],
  },
}

function successBody() {
  return {
    model: "jev-1.13.0",
    answers: {
      billing: { type: "noul", noul: 0.98 },
      tone: {
        type: "choice",
        choice: "angry",
        confidence: 0.7,
        probabilities: { angry: 0.15, calm: 0.8 },
      },
      urgency: {
        type: "score",
        score: 1.7,
        confidence: 0.55,
        legend: { "0": "can wait", "1": "this week", "2": "today" },
        probabilities: { "0": 0.1, "1": 0.1, "2": 0.8 },
      },
    },
    usage: { input_tokens: 120, output_tokens: 12 },
  }
}

function recordingFetch(status: number, body: unknown) {
  const calls: { url: string; body: string; headers: Record<string, string> }[] = []
  const fetchFn: FetchLike = vi.fn(async (url, init) => {
    calls.push({ url, body: init.body, headers: init.headers })
    return { status, json: async () => body }
  })
  return { calls, fetchFn }
}

function reasonOf(result: TriageResult): string {
  return result.status === "unevaluated" ? result.reason : "answered"
}

describe("jev provider", () => {
  it("no api key: unevaluated no-key, fetch never called", async () => {
    const { calls, fetchFn } = recordingFetch(200, successBody())
    const provider = createJevProvider({ fetchFn })
    const result = await provider.evaluate({ state: STATE, questions: QUESTIONS })
    expect(reasonOf(result)).toBe("no-key")
    expect(calls).toHaveLength(0)
  })

  it("success: parses all three answer types, maps usage, masks the request", async () => {
    const { calls, fetchFn } = recordingFetch(200, successBody())
    const provider = createJevProvider({ apiKey: "test-key", fetchFn })
    const result = await provider.evaluate({ state: STATE, questions: QUESTIONS })
    expect(result.status).toBe("answered")
    if (result.status === "answered") {
      expect(result.model).toBe("jev-1.13.0")
      expect(result.usage).toEqual({ inputTokens: 120, outputTokens: 12 })
      expect(result.answers["billing"]).toEqual({ type: "noul", noul: 0.98 })
      expect(result.answers["tone"]).toEqual({
        type: "choice",
        choice: "angry",
        confidence: 0.7,
        probabilities: { angry: 0.15, calm: 0.8 },
      })
      expect(result.answers["urgency"]?.type).toBe("score")
    }
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toBe("https://api.typesafe.ai/v1/systemone")
    expect(calls[0]?.headers["Authorization"]).toBe("Bearer test-key")
    const sentBody = calls[0]?.body ?? ""
    expect(sentBody).not.toContain("anna@example.org")
    expect(sentBody).not.toContain("+49 30 901 820")
    expect(sentBody).toContain("[email]")
    expect(sentBody).toContain("[phone]")
    expect(JSON.parse(sentBody).model).toBe("jev-latest")
    expect(provider.endpointHost).toBe("api.typesafe.ai")
    expect(provider.trafficStats?.().bytesSent).toBeGreaterThan(0)
  })

  it("custom baseUrl trailing slash is trimmed", async () => {
    const { calls, fetchFn } = recordingFetch(200, successBody())
    const provider = createJevProvider({
      apiKey: "k",
      baseUrl: "https://gateway.example.test/",
      fetchFn,
    })
    await provider.evaluate({ state: "x", questions: QUESTIONS })
    expect(calls[0]?.url).toBe("https://gateway.example.test/v1/systemone")
  })

  it.each([
    [401, "unauthorized"],
    [422, "invalid-request"],
    [400, "invalid-request"],
    [429, "rate-limited"],
    [529, "overloaded"],
    [500, "network-error"],
  ])("HTTP %s maps to %s", async (status, reason) => {
    const { fetchFn } = recordingFetch(status, {})
    const provider = createJevProvider({ apiKey: "k", fetchFn })
    const result = await provider.evaluate({ state: "x", questions: QUESTIONS })
    expect(reasonOf(result)).toBe(reason)
  })

  it("timeout aborts into unevaluated timeout", async () => {
    const fetchFn: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const error = new Error("aborted")
          error.name = "AbortError"
          reject(error)
        })
      })
    const provider = createJevProvider({ apiKey: "k", fetchFn, timeoutMs: 20 })
    const result = await provider.evaluate({ state: "x", questions: QUESTIONS })
    expect(reasonOf(result)).toBe("timeout")
  })

  it("budget exhausted after maxRequests, fetch called once", async () => {
    const { calls, fetchFn } = recordingFetch(200, successBody())
    const provider = createJevProvider({ apiKey: "k", fetchFn, maxRequests: 1 })
    const first = await provider.evaluate({ state: "x", questions: QUESTIONS })
    const second = await provider.evaluate({ state: "x", questions: QUESTIONS })
    expect(first.status).toBe("answered")
    expect(reasonOf(second)).toBe("budget-exhausted")
    expect(calls).toHaveLength(1)
    expect(provider.requestsUsed()).toBe(1)
  })

  it("malformed answers are bad-response", async () => {
    const badBodies: unknown[] = [
      { model: "m", answers: { billing: { type: "noul", noul: 0.5 } }, usage: {} },
      {
        model: "m",
        answers: {
          billing: { type: "noul", noul: 1.4 },
          tone: successBody().answers.tone,
          urgency: successBody().answers.urgency,
        },
        usage: {},
      },
      {
        model: "m",
        answers: {
          billing: { type: "choice", choice: "angry" },
          tone: successBody().answers.tone,
          urgency: successBody().answers.urgency,
        },
        usage: {},
      },
    ]
    for (const body of badBodies) {
      const { fetchFn } = recordingFetch(200, body)
      const provider = createJevProvider({ apiKey: "k", fetchFn })
      const result = await provider.evaluate({ state: "x", questions: QUESTIONS })
      expect(reasonOf(result)).toBe("bad-response")
    }
  })

  it("invalid question never reaches the network", async () => {
    const { calls, fetchFn } = recordingFetch(200, successBody())
    const provider = createJevProvider({ apiKey: "k", fetchFn })
    const result = await provider.evaluate({
      state: "x",
      questions: { q: { type: "choice", criteria: {} } },
    })
    expect(reasonOf(result)).toBe("invalid-question")
    expect(calls).toHaveLength(0)
  })
})
