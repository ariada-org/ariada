// SPDX-License-Identifier: EUPL-1.2

/**
 * Calibration measurement for binary scorers: reliability bins,
 * expected calibration error (ECE), accuracy at a cut, and Brier
 * score. Input is (probability, describes) pairs — for example
 * from the shared labelled set in examples/labelled-set.json.
 * Pure functions, no I/O, so a measurement can be re-run by anyone
 * against the same labels and must reproduce the same numbers.
 */

export interface CalibrationCase {
  /** Scorer's probability that the text describes its target, 0..1. */
  probability: number
  /** Ground-truth label. */
  describes: boolean
}

export interface ReliabilityBin {
  lower: number
  upper: number
  count: number
  meanProbability: number | null
  fractionDescribes: number | null
}

function assertProbability(probability: number): void {
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError(`probability out of range [0,1]: ${probability}`)
  }
}

export function reliabilityBins(
  cases: readonly CalibrationCase[],
  binCount = 10,
): ReliabilityBin[] {
  if (!Number.isInteger(binCount) || binCount < 1) {
    throw new RangeError(`binCount must be a positive integer: ${binCount}`)
  }
  const bins: ReliabilityBin[] = Array.from({ length: binCount }, (_, index) => ({
    lower: index / binCount,
    upper: (index + 1) / binCount,
    count: 0,
    meanProbability: null,
    fractionDescribes: null,
  }))
  const probabilitySums = new Array<number>(binCount).fill(0)
  const describeCounts = new Array<number>(binCount).fill(0)
  for (const testCase of cases) {
    assertProbability(testCase.probability)
    const index = Math.min(binCount - 1, Math.floor(testCase.probability * binCount))
    const bin = bins[index]
    if (bin === undefined) continue
    bin.count += 1
    probabilitySums[index] = (probabilitySums[index] ?? 0) + testCase.probability
    if (testCase.describes) {
      describeCounts[index] = (describeCounts[index] ?? 0) + 1
    }
  }
  for (const [index, bin] of bins.entries()) {
    if (bin.count > 0) {
      bin.meanProbability = (probabilitySums[index] ?? 0) / bin.count
      bin.fractionDescribes = (describeCounts[index] ?? 0) / bin.count
    }
  }
  return bins
}

/** Weighted |accuracy - confidence| across bins. 0 = perfectly calibrated. */
export function expectedCalibrationError(
  cases: readonly CalibrationCase[],
  binCount = 10,
): number | null {
  if (cases.length === 0) return null
  let total = 0
  for (const bin of reliabilityBins(cases, binCount)) {
    if (bin.count === 0 || bin.meanProbability === null || bin.fractionDescribes === null) {
      continue
    }
    total += (bin.count / cases.length) * Math.abs(bin.fractionDescribes - bin.meanProbability)
  }
  return total
}

/** Fraction of cases where (p >= cut) matches the label. */
export function accuracyAtCut(cases: readonly CalibrationCase[], cut = 0.5): number | null {
  if (cases.length === 0) return null
  let correct = 0
  for (const testCase of cases) {
    assertProbability(testCase.probability)
    if (testCase.probability >= cut === testCase.describes) {
      correct += 1
    }
  }
  return correct / cases.length
}

/** Platt-scaling parameters: recalibrated p = sigmoid(a * logit(p) + b). */
export interface PlattScaling {
  a: number
  b: number
}

function clippedLogit(probability: number): number {
  const clipped = Math.min(1 - 1e-6, Math.max(1e-6, probability))
  return Math.log(clipped / (1 - clipped))
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value))
}

/**
 * Fit Platt scaling (logistic recalibration on logit(p)) by gradient
 * descent on log-loss. Deterministic: fixed init (a=1, b=0), fixed
 * step count. Use after quantising a local model — quantisation
 * shifts outputs, and the shift is exactly what a,b absorb.
 * Returns the identity scaling for empty input.
 */
export function fitPlattScaling(
  cases: readonly CalibrationCase[],
  iterations = 300,
  learningRate = 0.1,
): PlattScaling {
  let a = 1
  let b = 0
  if (cases.length === 0) return { a, b }
  const prepared = cases.map((testCase) => {
    assertProbability(testCase.probability)
    return { logit: clippedLogit(testCase.probability), y: testCase.describes ? 1 : 0 }
  })
  for (let step = 0; step < iterations; step += 1) {
    let gradA = 0
    let gradB = 0
    for (const entry of prepared) {
      const error = sigmoid(a * entry.logit + b) - entry.y
      gradA += error * entry.logit
      gradB += error
    }
    a -= (learningRate * gradA) / prepared.length
    b -= (learningRate * gradB) / prepared.length
  }
  return { a, b }
}

/** Apply a fitted Platt scaling to one probability. */
export function applyPlattScaling(probability: number, scaling: PlattScaling): number {
  assertProbability(probability)
  return sigmoid(scaling.a * clippedLogit(probability) + scaling.b)
}

/** Mean squared error of probabilities against labels. Lower is better. */
export function brierScore(cases: readonly CalibrationCase[]): number | null {
  if (cases.length === 0) return null
  let sum = 0
  for (const testCase of cases) {
    assertProbability(testCase.probability)
    sum += (testCase.probability - (testCase.describes ? 1 : 0)) ** 2
  }
  return sum / cases.length
}
