// SPDX-License-Identifier: EUPL-1.2
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildGraphDetailed, type GraphNode } from "@ariada-org/code-graph"
import type { Question, TriageProvider } from "@ariada-org/semantic-triage"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  FileQuantumCache,
  collectQuanta,
  containsSecretShape,
  evaluateQuanta,
  packQuanta,
  quantiseNode,
  quantumCacheKey,
  type Quantum,
  type TriageRule,
} from "../src/index.js"

function nodeOf(partial: Partial<GraphNode>): GraphNode {
  return {
    id: "function:formatPrice",
    kind: "function",
    name: "formatPrice",
    qualifiedName: "formatPrice",
    filePath: "lib.ts",
    contentHash: "deadbeef",
    ...partial,
  }
}

const RULE_QUESTION: Question = {
  type: "noul",
  instructions: "Does this code contain a bug?",
}

// Fake secret-shaped fixtures, assembled from fragments at runtime so the
// source text itself carries no scanner-matching literal. The runtime
// strings are exactly the shapes the masking code must catch.
const FAKE_SK_PREFIX = ["s", "k-", "proj-"].join("")
const FAKE_SK_KEY = ["s", "k-", "proj-", "abcdefghijklmnop"].join("")
const FAKE_GITHUB_TOKEN = ["g", "hp_", "1234567890", "abcdefghijklmnopqrst"].join("")
const FAKE_AWS_KEY = ["AK", "IA", "IOSFODNN7", "EXAMPLE"].join("")
const FAKE_GOOGLE_KEY = ["AI", "zaSyD", "1234567890", "abcdefghijklmnopqrstuv"].join("")
const FAKE_SLACK_TOKEN = ["x", "oxb-", "123456789012-", "abcdefghij"].join("")
const FAKE_JWT = ["ey", "JhbGciOiJIUzI1NiJ9", ".", "ey", "JzdWIiOiIxIn0", ".", "signaturepart123"].join("")
const FAKE_BEARER_VALUE = ["Bea", "rer ", "abcdefghijklmnopqrstuvwxyz"].join("")
const FAKE_PASSWORD_VALUE = ["hunter", "2hunter", "2"].join("")
const FAKE_RSA_BLOCK = [
  ["-----BE", "GIN RSA PRIV", "ATE KEY-----"].join(""),
  "MIIEowIBAAKCAQEAsecret",
  ["-----EN", "D RSA PRIV", "ATE KEY-----"].join(""),
].join("\n")

describe("quantiseNode", () => {
  it("assembles source, callee/caller signatures, imports and types; callee body absent", () => {
    const quantum = quantiseNode(
      {
        node: nodeOf({}),
        sourceText: "export function formatPrice(cents: number) { return INNER_BODY_MARKER; }",
        calleeSignatures: ["function helper(x: number): number"],
        callerSignatures: ["function renderTotal(): string"],
        imports: ["./money.js"],
        typeNames: ["Money"],
      },
      "bug-check",
    )
    expect(quantum.text).toContain("node function:formatPrice (lib.ts)")
    expect(quantum.text).toContain("INNER_BODY_MARKER")
    expect(quantum.text).toContain("- function helper(x: number): number")
    expect(quantum.text).toContain("- function renderTotal(): string")
    expect(quantum.text).toContain("- ./money.js")
    expect(quantum.text).toContain("- Money")
    expect(quantum.nodeId).toBe("function:formatPrice")
    expect(quantum.ruleId).toBe("bug-check")
    expect(quantum.tokenEstimate).toBeGreaterThan(0)
  })

  it("masks every secret shape before the text leaves the process", () => {
    const secretSource = [
      `const a = "${FAKE_SK_KEY}";`,
      `const b = "${FAKE_GITHUB_TOKEN}";`,
      `const c = "${FAKE_AWS_KEY}";`,
      `const d = "${FAKE_GOOGLE_KEY}";`,
      `const e = "${FAKE_SLACK_TOKEN}";`,
      `const f = "${FAKE_JWT}";`,
      `const g = "${FAKE_BEARER_VALUE}";`,
      `const password = "${FAKE_PASSWORD_VALUE}";`,
      FAKE_RSA_BLOCK,
    ].join("\n")
    const quantum = quantiseNode(
      {
        node: nodeOf({}),
        sourceText: secretSource,
        calleeSignatures: [],
        callerSignatures: [],
        imports: [],
        typeNames: [],
      },
      "bug-check",
    )
    expect(containsSecretShape(quantum.text)).toBe(false)
    expect(quantum.text).not.toContain(FAKE_SK_PREFIX)
    expect(quantum.text).not.toContain(FAKE_AWS_KEY)
    expect(quantum.text).not.toContain(FAKE_PASSWORD_VALUE)
    expect(quantum.text).toContain("[secret]")
  })
})

describe("collectQuanta", () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "ariada-quantiser-"))
    await mkdir(join(root, "src"), { recursive: true })
    await writeFile(
      join(root, "src", "lib.ts"),
      [
        "export interface Money { amount: number }",
        "export function formatPrice(money: Money): string {",
        "  const hidden = 'CALLEE_BODY_MARKER';",
        "  return money.amount.toFixed(2) + hidden;",
        "}",
        "",
      ].join("\n"),
    )
    await writeFile(
      join(root, "src", "view.ts"),
      [
        "import { formatPrice, type Money } from './lib';",
        "export function renderTotal(money: Money): string {",
        "  return 'total: ' + formatPrice(money);",
        "}",
        "",
      ].join("\n"),
    )
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("prefilter gates rules; callees contribute signatures, not bodies", async () => {
    const { snapshot, parsedFiles } = await buildGraphDetailed([join(root, "src")])
    const rules: TriageRule[] = [
      {
        id: "functions-only",
        question: RULE_QUESTION,
        prefilter: (node) => node.kind === "function",
      },
      {
        id: "never",
        question: RULE_QUESTION,
        prefilter: () => false,
      },
    ]
    const quanta = collectQuanta(parsedFiles, snapshot, rules)
    expect(quanta.length).toBeGreaterThan(0)
    expect(quanta.every((quantum) => quantum.ruleId === "functions-only")).toBe(true)
    const view = quanta.find((quantum) => quantum.nodeId.includes("renderTotal"))
    expect(view?.text).toContain("formatPrice(money: Money): string")
    expect(view?.text).not.toContain("CALLEE_BODY_MARKER")
    expect(view?.text).toContain("Money")
  })
})

describe("packQuanta", () => {
  const fake = (index: number, tokenEstimate: number): Quantum => ({
    nodeId: `function:f${index}`,
    ruleId: "r",
    text: "x".repeat(40),
    tokenEstimate,
  })

  it("groups under the budget and flags oversized singletons", () => {
    const packs = packQuanta([fake(0, 100), fake(1, 100), fake(2, 100)], () => RULE_QUESTION, 250)
    expect(packs.map((pack) => pack.quantumIndexes)).toEqual([[0, 1], [2]])
    expect(Object.keys(packs[0]?.questions ?? {})).toEqual(["q0", "q1"])

    const oversized = packQuanta([fake(0, 9999)], () => RULE_QUESTION, 100)
    expect(oversized).toHaveLength(1)
    expect(oversized[0]?.oversized).toBe(true)
    expect(oversized[0]?.quantumIndexes).toEqual([0])
  })
})

describe("quantum cache", () => {
  it("keys cover text, question schema and model version", () => {
    const base = { text: "abc", questionSchema: "{}", modelVersion: "m1" }
    const key = quantumCacheKey(base)
    expect(quantumCacheKey(base)).toBe(key)
    expect(quantumCacheKey({ ...base, text: "abd" })).not.toBe(key)
    expect(quantumCacheKey({ ...base, modelVersion: "m2" })).not.toBe(key)
    expect(quantumCacheKey({ ...base, questionSchema: "{\"x\":1}" })).not.toBe(key)
  })

  it("file cache round-trips across instances and survives corruption", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ariada-quantiser-cache-"))
    try {
      const path = join(dir, "cache.json")
      const first = new FileQuantumCache(path)
      await first.set("k1", "v1")
      const second = new FileQuantumCache(path)
      expect(await second.get("k1")).toBe("v1")
      await writeFile(path, "{corrupt")
      const third = new FileQuantumCache(path)
      expect(await third.get("k1")).toBeUndefined()
      await third.set("k2", "v2")
      expect(await new FileQuantumCache(path).get("k2")).toBe("v2")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

function countingProvider() {
  const states: string[] = []
  let calls = 0
  const provider: TriageProvider = {
    id: "fake",
    endpointHost: "fake.test",
    trafficStats: () => ({ bytesSent: 0 }),
    async evaluate(request) {
      calls += 1
      states.push(String(request.state))
      const answers: Record<string, { type: "noul"; noul: number }> = {}
      for (const questionId of Object.keys(request.questions)) {
        answers[questionId] = { type: "noul", noul: 0.1 }
      }
      return { status: "answered", answers, model: "fake-1" }
    },
  }
  return { provider, calls: () => calls, states }
}

describe("evaluateQuanta", () => {
  const quanta: Quantum[] = [0, 1, 2].map((index) => ({
    nodeId: `function:f${index}`,
    ruleId: "r",
    text: `quantum text ${index} ${FAKE_SK_KEY}`,
    tokenEstimate: 10,
  }))

  it("second run over unchanged quanta makes zero provider requests; secrets never sent", async () => {
    const { provider, calls, states } = countingProvider()
    const cacheRun = new Map<string, string>()
    const cache = {
      async get(key: string) {
        return cacheRun.get(key)
      },
      async set(key: string, value: string) {
        cacheRun.set(key, value)
      },
    }
    const input = {
      quanta,
      questionFor: () => RULE_QUESTION,
      provider,
      cache,
      modelVersion: "fake-1",
    }
    const first = await evaluateQuanta(input)
    expect(first.size).toBe(3)
    expect(calls()).toBe(1)
    for (const state of states) {
      expect(containsSecretShape(state)).toBe(false)
      expect(state).not.toContain(FAKE_SK_PREFIX)
    }

    const second = await evaluateQuanta(input)
    expect(second.size).toBe(3)
    expect(calls()).toBe(1)

    const changedQuanta = quanta.map((quantum, index) =>
      index === 0 ? { ...quantum, text: `${quantum.text} changed` } : quantum,
    )
    const third = await evaluateQuanta({ ...input, quanta: changedQuanta })
    expect(third.size).toBe(3)
    expect(calls()).toBe(2)
    const lastState = states[states.length - 1] ?? ""
    expect(lastState).toContain("changed")
    expect(lastState).not.toContain("quantum text 1")
  })

  it("unevaluated provider results propagate per quantum and cache", async () => {
    let failingCalls = 0
    const failing: TriageProvider = {
      id: "failing",
      async evaluate() {
        failingCalls += 1
        return { status: "unevaluated", reason: "rate-limited" }
      },
    }
    const { MemoryQuantumCache } = await import("../src/index.js")
    const cache = new MemoryQuantumCache()
    const run = {
      quanta,
      questionFor: () => RULE_QUESTION,
      provider: failing,
      cache,
      modelVersion: "fake-1",
    }
    const first = await evaluateQuanta(run)
    for (const result of first.values()) {
      expect(result).toEqual({ status: "unevaluated", reason: "rate-limited" })
    }
    const second = await evaluateQuanta(run)
    expect(second.size).toBe(3)
    expect(failingCalls).toBe(1)
  })
})
