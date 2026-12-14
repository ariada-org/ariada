// SPDX-License-Identifier: EUPL-1.2
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import {
  accuracyAtCut,
  applyPlattScaling,
  brierScore,
  expectedCalibrationError,
  fitPlattScaling,
  reliabilityBins,
  scoreAltTextHeuristic,
  type CalibrationCase,
} from "../src/index.js"

const here = dirname(fileURLToPath(import.meta.url))

describe("scoreAltTextHeuristic", () => {
  it("scores file-name alt text at the floor", () => {
    expect(scoreAltTextHeuristic("IMG_2031.jpg", "IMG_2031.jpg")).toBe(0.05)
    expect(scoreAltTextHeuristic("photo.png", "photo.png")).toBe(0.05)
    expect(scoreAltTextHeuristic("DSC0042", "DSC0042.jpg")).toBe(0.05)
  })

  it("scores lone generic words low and long descriptions high", () => {
    expect(scoreAltTextHeuristic("logo", "logo.svg")).toBe(0.1)
    expect(scoreAltTextHeuristic("image", "photo.png")).toBe(0.1)
    expect(scoreAltTextHeuristic("Cat", "cat.jpg")).toBe(0.3)
    expect(scoreAltTextHeuristic("Team photo", "team.jpg")).toBe(0.55)
    expect(
      scoreAltTextHeuristic("Photograph of the team at the 2026 launch event", "IMG_1.jpg"),
    ).toBe(0.9)
  })

  it("scores empty text at the floor", () => {
    expect(scoreAltTextHeuristic("   ", "a.jpg")).toBe(0.05)
  })
})

describe("calibration metrics", () => {
  it("bin-matched scores give ECE 0, accuracy 0.9, Brier 0.09", () => {
    const cases = [
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: true },
      { probability: 0.9, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: false },
      { probability: 0.1, describes: true },
    ]
    expect(expectedCalibrationError(cases)).toBeCloseTo(0, 10)
    expect(accuracyAtCut(cases)).toBe(0.9)
    expect(brierScore(cases)).toBeCloseTo(0.09, 10)
  })

  it("confidently wrong scores give ECE near the confidence", () => {
    const cases = [{ probability: 0.9, describes: false }]
    expect(expectedCalibrationError(cases)).toBeCloseTo(0.9, 10)
    expect(accuracyAtCut(cases)).toBe(0)
    expect(brierScore(cases)).toBeCloseTo(0.81, 10)
  })

  it("bins carry counts, means and label fractions; empty bins stay null", () => {
    const bins = reliabilityBins(
      [
        { probability: 0.05, describes: false },
        { probability: 0.15, describes: true },
      ],
      10,
    )
    expect(bins[0]).toEqual({
      lower: 0,
      upper: 0.1,
      count: 1,
      meanProbability: 0.05,
      fractionDescribes: 0,
    })
    expect(bins[1]?.fractionDescribes).toBe(1)
    expect(bins[5]?.count).toBe(0)
    expect(bins[5]?.meanProbability).toBeNull()
  })

  it("empty input yields null metrics, out-of-range probabilities throw", () => {
    expect(expectedCalibrationError([])).toBeNull()
    expect(accuracyAtCut([])).toBeNull()
    expect(brierScore([])).toBeNull()
    expect(() => reliabilityBins([{ probability: 1.4, describes: true }])).toThrow(RangeError)
  })
})

describe("heuristic on the shared labelled set", () => {
  it("separates the 18 labelled cases without error", () => {
    const labelledSet = JSON.parse(
      readFileSync(join(here, "..", "examples", "labelled-set.json"), "utf8"),
    ) as { cases: Array<{ text: string; fileName?: string; describes: boolean }> }
    const cases = labelledSet.cases.map((testCase) => ({
      probability: scoreAltTextHeuristic(testCase.text, testCase.fileName),
      describes: testCase.describes,
    }))
    expect(cases).toHaveLength(18)
    // The two-word link labels ("click here", "read more") score 0.55 —
    // above the cut — which is exactly the word-list ceiling calibration
    // measurement exists to expose. 16/18 is the honest number.
    expect(accuracyAtCut(cases)).toBeCloseTo(16 / 18, 10)
  })
})

describe("Platt recalibration", () => {
  it("expands under-confident (shrunk) probabilities back toward calibration", () => {
    const clean: CalibrationCase[] = [
      ...Array.from({ length: 10 }, () => ({ probability: 0.95, describes: true })),
      ...Array.from({ length: 9 }, () => ({ probability: 0.95, describes: false })),
      ...Array.from({ length: 10 }, () => ({ probability: 0.05, describes: false })),
      ...Array.from({ length: 1 }, () => ({ probability: 0.05, describes: true })),
    ]
    const shrunk = clean.map((entry) => ({
      ...entry,
      probability: 0.5 + (entry.probability - 0.5) * 0.4,
    }))
    const before = expectedCalibrationError(shrunk)
    const scaling = fitPlattScaling(shrunk)
    const recalibrated = shrunk.map((entry) => ({
      probability: applyPlattScaling(entry.probability, scaling),
      describes: entry.describes,
    }))
    const after = expectedCalibrationError(recalibrated)
    expect(scaling.a).toBeGreaterThan(1)
    expect(before).not.toBeNull()
    expect(after).not.toBeNull()
    expect(after ?? Infinity).toBeLessThan(before ?? 0)
  })

  it("identity scaling is the empty fit and leaves 0.5 fixed", () => {
    expect(fitPlattScaling([])).toEqual({ a: 1, b: 0 })
    expect(applyPlattScaling(0.5, { a: 1, b: 0 })).toBeCloseTo(0.5, 10)
    expect(applyPlattScaling(0, { a: 1, b: 0 })).toBeGreaterThan(0)
    expect(applyPlattScaling(1, { a: 1, b: 0 })).toBeLessThan(1)
  })

  it("already-calibrated scores are not made worse", () => {
    const cases: CalibrationCase[] = [
      ...Array.from({ length: 9 }, () => ({ probability: 0.9, describes: true })),
      { probability: 0.9, describes: false },
      ...Array.from({ length: 9 }, () => ({ probability: 0.1, describes: false })),
      { probability: 0.1, describes: true },
    ]
    const before = expectedCalibrationError(cases) ?? 0
    const scaling = fitPlattScaling(cases)
    const after =
      expectedCalibrationError(
        cases.map((entry) => ({
          probability: applyPlattScaling(entry.probability, scaling),
          describes: entry.describes,
        })),
      ) ?? 0
    expect(after).toBeLessThanOrEqual(before + 0.02)
  })
})
