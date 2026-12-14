// SPDX-License-Identifier: EUPL-1.2
import type {
  Answer,
  Question,
  TriageProvider,
} from "@ariada-org/semantic-triage"
import { describe, expect, it } from "vitest"

import {
  QUANTUM_SEPARATOR,
  evaluateCascade,
  type Quantum,
} from "../src/index.js"

const QUESTION: Question = { type: "noul", instructions: "Is it bad?" }
const questionFor = (): Question => QUESTION

function quantum(index: number, marker: string): Quantum {
  return {
    nodeId: `function:f${index}`,
    ruleId: "r",
    text: `quantum ${index} ${marker}`,
    tokenEstimate: 10,
  }
}

function markerProvider(
  id: string,
  decide: (segment: string) => Answer,
): { provider: TriageProvider; calls: () => number } {
  let calls = 0
  const provider: TriageProvider = {
    id,
    endpointHost: `${id}.test`,
    trafficStats: () => ({ bytesSent: 0 }),
    async evaluate(request) {
      calls += 1
      const segments = String(request.state).split(QUANTUM_SEPARATOR)
      const answers: Record<string, Answer> = {}
      for (const questionId of Object.keys(request.questions)) {
        const position = Number(questionId.slice(1))
        answers[questionId] = decide(segments[position] ?? "")
      }
      return { status: "answered", answers, model: id }
    },
  }
  return { provider, calls: () => calls }
}

const localDecide = (segment: string): Answer => ({
  type: "noul",
  noul: segment.includes("UNCERTAIN") ? 0.5 : segment.includes("BAD") ? 0.95 : 0.05,
})
const hostedDecide = (segment: string): Answer => ({
  type: "noul",
  noul: segment.includes("UNCERTAIN") ? 0.9 : 0.1,
})

const QUANTA = [quantum(0, "plain good"), quantum(1, "UNCERTAIN case"), quantum(2, "BAD thing")]

function answerOf(
  results: Map<string, { status: string; answers?: Record<string, Answer> }>,
  index: number,
): Answer | undefined {
  return results.get(`function:f${index}|r`)?.answers?.["q"]
}

describe("evaluateCascade", () => {
  it("escalates only the uncertain quantum; shareLeftMachine is measured", async () => {
    const local = markerProvider("local", localDecide)
    const hosted = markerProvider("hosted", hostedDecide)
    const { results, report } = await evaluateCascade(QUANTA, questionFor, {
      local: local.provider,
      hosted: hosted.provider,
      localModelVersion: "local-1",
      hostedModelVersion: "hosted-1",
    })
    expect(report).toMatchObject({
      totalQuanta: 3,
      locallyAnswered: 3,
      escalated: 1,
      hostedAnswered: 1,
      uncertainKeptLocal: 0,
      hostedFailedKeptLocal: 0,
      unevaluated: 0,
    })
    expect(report.shareLeftMachine).toBeCloseTo(1 / 3, 10)
    expect(answerOf(results, 1)).toEqual({ type: "noul", noul: 0.9 })
    expect(answerOf(results, 0)).toEqual({ type: "noul", noul: 0.05 })
    expect(hosted.calls()).toBe(1)
  })

  it("without a hosted provider, uncertain answers stay local and share is 0", async () => {
    const local = markerProvider("local", localDecide)
    const { results, report } = await evaluateCascade(QUANTA, questionFor, {
      local: local.provider,
      localModelVersion: "local-1",
    })
    expect(report.escalated).toBe(0)
    expect(report.uncertainKeptLocal).toBe(1)
    expect(report.shareLeftMachine).toBe(0)
    expect(answerOf(results, 1)).toEqual({ type: "noul", noul: 0.5 })
  })

  it("hosted failure keeps the local answer and is counted, not silent", async () => {
    const local = markerProvider("local", localDecide)
    const failing: TriageProvider = {
      id: "failing",
      async evaluate() {
        return { status: "unevaluated", reason: "rate-limited" }
      },
    }
    const { results, report } = await evaluateCascade(QUANTA, questionFor, {
      local: local.provider,
      hosted: failing,
      localModelVersion: "local-1",
      hostedModelVersion: "hosted-1",
    })
    expect(report.escalated).toBe(1)
    expect(report.hostedAnswered).toBe(0)
    expect(report.hostedFailedKeptLocal).toBe(1)
    expect(report.shareLeftMachine).toBeCloseTo(1 / 3, 10)
    expect(answerOf(results, 1)).toEqual({ type: "noul", noul: 0.5 })
  })

  it("all confident: hosted provider is never called", async () => {
    const local = markerProvider("local", localDecide)
    const hosted = markerProvider("hosted", hostedDecide)
    const { report } = await evaluateCascade(
      [quantum(0, "plain good"), quantum(2, "BAD thing")],
      questionFor,
      {
        local: local.provider,
        hosted: hosted.provider,
        localModelVersion: "local-1",
        hostedModelVersion: "hosted-1",
      },
    )
    expect(report.escalated).toBe(0)
    expect(report.shareLeftMachine).toBe(0)
    expect(hosted.calls()).toBe(0)
  })

  it("choice answers escalate on low confidence", async () => {
    const localChoice: TriageProvider = {
      id: "local-choice",
      async evaluate(request) {
        const answers: Record<string, Answer> = {}
        for (const questionId of Object.keys(request.questions)) {
          answers[questionId] = {
            type: "choice",
            choice: "alpha",
            confidence: 0.3,
            probabilities: { alpha: 0.3, beta: 0.7 },
          }
        }
        return { status: "answered", answers, model: "local-choice" }
      },
    }
    const hostedChoice: TriageProvider = {
      id: "hosted-choice",
      async evaluate(request) {
        const answers: Record<string, Answer> = {}
        for (const questionId of Object.keys(request.questions)) {
          answers[questionId] = {
            type: "choice",
            choice: "beta",
            confidence: 0.9,
            probabilities: { alpha: 0.1, beta: 0.9 },
          }
        }
        return { status: "answered", answers, model: "hosted-choice" }
      },
    }
    const choiceQuestion: Question = {
      type: "choice",
      instructions: "Pick one",
      criteria: { alpha: "first", beta: "second" },
    }
    const { results, report } = await evaluateCascade(
      [quantum(0, "anything")],
      () => choiceQuestion,
      {
        local: localChoice,
        hosted: hostedChoice,
        localModelVersion: "local-1",
        hostedModelVersion: "hosted-1",
      },
    )
    expect(report.escalated).toBe(1)
    expect(answerOf(results, 0)).toEqual({
      type: "choice",
      choice: "beta",
      confidence: 0.9,
      probabilities: { alpha: 0.1, beta: 0.9 },
    })
  })
})
