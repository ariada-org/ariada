// SPDX-License-Identifier: EUPL-1.2
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  Answer,
  EvaluationRequest,
  Question,
  TriageProvider,
  TriageResult,
} from "@ariada-org/semantic-triage"
import { describe, expect, it } from "vitest"

import {
  FileQuantumCache,
  createScheduledProvider,
  evaluateQuanta,
  type Quantum,
  type SchedulerClock,
  type SchedulerCounters,
} from "../src/index.js"

class FakeClock implements SchedulerClock {
  private currentMs = 0
  readonly sleeps: number[] = []

  now(): number {
    return this.currentMs
  }

  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms)
    this.currentMs += ms
  }
}

const ANSWERED: TriageResult = {
  status: "answered",
  answers: { q: { type: "noul", noul: 0.1 } },
  model: "scripted-1",
}
const RATE_LIMITED: TriageResult = { status: "unevaluated", reason: "rate-limited" }

interface Scripted {
  provider: TriageProvider
  calls: () => number
}

function scriptedProvider(
  results: readonly TriageResult[],
  options: { retryAfterMs?: number } = {},
): Scripted {
  let calls = 0
  const provider: TriageProvider = {
    id: "scripted",
    async evaluate() {
      const result = results[Math.min(calls, results.length - 1)] ?? ANSWERED
      calls += 1
      return result
    },
    ...(options.retryAfterMs === undefined
      ? {}
      : { lastRetryAfterMs: () => options.retryAfterMs }),
  }
  return { provider, calls: () => calls }
}

const REQUEST: EvaluationRequest = {
  state: "quantum text",
  questions: { q: { type: "noul", instructions: "Is it bad?" } },
}

function alwaysAnsweringProvider(id: string): Scripted & {
  states: string[]
} {
  let calls = 0
  const states: string[] = []
  const provider: TriageProvider = {
    id,
    async evaluate(request) {
      calls += 1
      states.push(String(request.state))
      const answers: Record<string, Answer> = {}
      for (const questionId of Object.keys(request.questions)) {
        answers[questionId] = { type: "noul", noul: 0.1 }
      }
      return { status: "answered", answers, model: id }
    },
  }
  return { provider, calls: () => calls, states }
}

describe("createScheduledProvider token buckets", () => {
  it("requests-per-minute bucket throttles the third request in a minute", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([ANSWERED])
    const scheduled = createScheduledProvider(inner.provider, {
      requestsPerMinute: 2,
      clock,
    })
    await scheduled.evaluate(REQUEST)
    await scheduled.evaluate(REQUEST)
    await scheduled.evaluate(REQUEST)
    const counters = scheduled.counters()
    expect(counters.requestsSent).toBe(3)
    expect(counters.waits).toBe(1)
    expect(counters.waitedMs).toBe(30000)
    expect(clock.sleeps).toEqual([30000])
  })

  it("tokens-per-minute bucket throttles on estimated request size", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([ANSWERED])
    const scheduled = createScheduledProvider(inner.provider, {
      tokensPerMinute: 100,
      estimateRequestTokens: () => 60,
      clock,
    })
    await scheduled.evaluate(REQUEST)
    await scheduled.evaluate(REQUEST)
    const counters = scheduled.counters()
    expect(counters.requestsSent).toBe(2)
    expect(counters.estimatedInputTokens).toBe(120)
    expect(counters.waitedMs).toBe(12000)
  })

  it("unlimited by default: no waits, counters still run", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([ANSWERED])
    const scheduled = createScheduledProvider(inner.provider, { clock })
    await scheduled.evaluate(REQUEST)
    expect(scheduled.counters().requestsSent).toBe(1)
    expect(scheduled.counters().waits).toBe(0)
    expect(clock.sleeps).toEqual([])
  })

  it("rejects non-positive minute budgets", () => {
    const inner = scriptedProvider([ANSWERED])
    expect(() =>
      createScheduledProvider(inner.provider, { requestsPerMinute: 0 }),
    ).toThrow(RangeError)
  })
})

describe("createScheduledProvider retries", () => {
  it("honours Retry-After before retrying a rate-limited answer", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([RATE_LIMITED, RATE_LIMITED, ANSWERED], {
      retryAfterMs: 5000,
    })
    const scheduled = createScheduledProvider(inner.provider, { clock })
    const result = await scheduled.evaluate(REQUEST)
    expect(result.status).toBe("answered")
    const counters = scheduled.counters()
    expect(counters.requestsSent).toBe(3)
    expect(counters.retries).toBe(2)
    expect(counters.rateLimitedResponses).toBe(2)
    expect(counters.waitedMs).toBe(10000)
    expect(clock.sleeps).toEqual([5000, 5000])
  })

  it("falls back to capped exponential backoff without a hint", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([RATE_LIMITED, RATE_LIMITED, ANSWERED])
    const scheduled = createScheduledProvider(inner.provider, {
      clock,
      retryBaseMs: 1000,
      retryMaxMs: 1500,
    })
    await scheduled.evaluate(REQUEST)
    expect(clock.sleeps).toEqual([1000, 1500])
    expect(scheduled.counters().waitedMs).toBe(2500)
  })

  it("returns the failure after retries are exhausted, counted", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([RATE_LIMITED])
    const scheduled = createScheduledProvider(inner.provider, {
      clock,
      maxRetries: 2,
      retryBaseMs: 100,
    })
    const result = await scheduled.evaluate(REQUEST)
    expect(result).toEqual(RATE_LIMITED)
    const counters = scheduled.counters()
    expect(counters.requestsSent).toBe(3)
    expect(counters.retries).toBe(2)
    expect(counters.exhaustedRetries).toBe(1)
  })

  it("non-retryable failures come back immediately", async () => {
    const clock = new FakeClock()
    const unauthorized: TriageResult = { status: "unevaluated", reason: "unauthorized" }
    const inner = scriptedProvider([unauthorized])
    const scheduled = createScheduledProvider(inner.provider, { clock })
    const result = await scheduled.evaluate(REQUEST)
    expect(result).toEqual(unauthorized)
    expect(scheduled.counters().requestsSent).toBe(1)
    expect(scheduled.counters().retries).toBe(0)
    expect(scheduled.counters().waitedMs).toBe(0)
  })
})

describe("createScheduledProvider counters and cost", () => {
  it("charges reported usage when the provider sends it", async () => {
    const clock = new FakeClock()
    const withUsage: TriageResult = {
      status: "answered",
      answers: { q: { type: "noul", noul: 0.2 } },
      model: "scripted-1",
      usage: { inputTokens: 1000, outputTokens: 500 },
    }
    const inner = scriptedProvider([withUsage])
    const scheduled = createScheduledProvider(inner.provider, {
      clock,
      estimateRequestTokens: () => 400,
      pricing: { inputUsdPerMillionTokens: 1, outputUsdPerMillionTokens: 2 },
    })
    await scheduled.evaluate(REQUEST)
    const counters = scheduled.counters()
    expect(counters.reportedInputTokens).toBe(1000)
    expect(counters.reportedOutputTokens).toBe(500)
    expect(counters.costUsd).toBeCloseTo(0.002, 12)
    expect(counters.estimatedInputTokens).toBe(400)
  })

  it("counts reported usage even without pricing configured", async () => {
    const clock = new FakeClock()
    const withUsage: TriageResult = {
      status: "answered",
      answers: { q: { type: "noul", noul: 0.2 } },
      model: "scripted-1",
      usage: { inputTokens: 700, outputTokens: 300 },
    }
    const inner = scriptedProvider([withUsage])
    const scheduled = createScheduledProvider(inner.provider, { clock })
    await scheduled.evaluate(REQUEST)
    const counters = scheduled.counters()
    expect(counters.reportedInputTokens).toBe(700)
    expect(counters.reportedOutputTokens).toBe(300)
    expect(counters.costUsd).toBe(0)
  })

  it("falls back to the estimate (input only) without reported usage", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([ANSWERED])
    const scheduled = createScheduledProvider(inner.provider, {
      clock,
      estimateRequestTokens: () => 500,
      pricing: { inputUsdPerMillionTokens: 2, outputUsdPerMillionTokens: 3 },
    })
    await scheduled.evaluate(REQUEST)
    expect(scheduled.counters().costUsd).toBeCloseTo(0.001, 12)
    expect(scheduled.counters().reportedInputTokens).toBe(0)
  })

  it("onCounters fires with a running snapshot after each attempt", async () => {
    const clock = new FakeClock()
    const inner = scriptedProvider([RATE_LIMITED, ANSWERED], { retryAfterMs: 10 })
    const seen: SchedulerCounters[] = []
    const scheduled = createScheduledProvider(inner.provider, {
      clock,
      onCounters: (counters) => {
        seen.push(counters)
      },
    })
    await scheduled.evaluate(REQUEST)
    expect(seen).toHaveLength(1)
    expect(seen[0]?.requestsSent).toBe(2)
    expect(seen[0]).toEqual(scheduled.counters())
  })
})

describe("resumption from the file cache", () => {
  const questionFor = (): Question => ({ type: "noul", instructions: "Is it bad?" })
  const quanta: Quantum[] = [0, 1, 2, 3].map((index) => ({
    nodeId: `function:f${index}`,
    ruleId: "r",
    text: `quantum ${index} MARKER${index} ${"word ".repeat(20)}`,
    tokenEstimate: 100,
  }))

  it("an interrupted run resumes without resending answered quanta", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ariada-scheduler-"))
    const cachePath = join(dir, "cache.json")
    try {
      let firstCalls = 0
      const dying: TriageProvider = {
        id: "dying",
        async evaluate(request) {
          firstCalls += 1
          if (firstCalls > 1) throw new Error("interrupted")
          const answers: Record<string, Answer> = {}
          for (const questionId of Object.keys(request.questions)) {
            answers[questionId] = { type: "noul", noul: 0.1 }
          }
          return { status: "answered", answers, model: "dying-1" }
        },
      }
      await expect(
        evaluateQuanta({
          quanta,
          questionFor,
          provider: dying,
          cache: new FileQuantumCache(cachePath),
          modelVersion: "v1",
          maxTokensPerRequest: 250,
        }),
      ).rejects.toThrow("interrupted")
      expect(firstCalls).toBe(2)

      const resumed = alwaysAnsweringProvider("resumed")
      const scheduled = createScheduledProvider(resumed.provider, {
        clock: new FakeClock(),
      })
      const results = await evaluateQuanta({
        quanta,
        questionFor,
        provider: scheduled,
        cache: new FileQuantumCache(cachePath),
        modelVersion: "v1",
        maxTokensPerRequest: 250,
      })
      expect(results.size).toBe(4)
      expect(scheduled.counters().requestsSent).toBe(1)
      expect(resumed.states).toHaveLength(1)
      expect(resumed.states[0]).toContain("MARKER2")
      expect(resumed.states[0]).toContain("MARKER3")
      expect(resumed.states[0]).not.toContain("MARKER0")
      expect(resumed.states[0]).not.toContain("MARKER1")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
