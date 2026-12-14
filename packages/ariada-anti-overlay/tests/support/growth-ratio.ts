// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB)
// SPDX-License-Identifier: EUPL-1.2
//
// Measuring the SHAPE of work rather than its duration.
//
// Asking whether a detector backtracks catastrophically is a question about
// shape: multiply the input tenfold and see whether the time follows the input
// (about ten times) or its square (about a hundred). A ceiling between those
// two answers separates them on any machine, which is why the tests that used
// to assert "under 500 ms" now assert a ratio instead.
//
// A ratio is a quotient of two independently noisy numbers, and contention can
// only ever push an observation upward — a core taken by another process, a
// collection pausing the thread. So every measurement here is the cheapest of
// several, and every ratio is the cheapest of several attempts. Both are the
// same argument applied at two levels, and the second level is here because
// the first was not enough:
//
//   a single reading per side  → 20, 31 and 65 for code that had not changed
//   cheapest of nine per side  → 45.65 against a ceiling of 40, on a runner
//                                building several packages at once, which
//                                refused a commit for three days
//
// An attempt that already answers below the ceiling ends the loop, so an
// unloaded machine pays exactly what it paid before and only a suspicious
// reading buys a second look. Genuinely quadratic work returns about a hundred
// on every attempt, so nothing is weakened by repeating the question.

/** Time one call, in milliseconds. */
export type Measurer = (work: () => Promise<unknown>) => Promise<number>;

export interface Workload<T> {
  /** Build the input at a given size. Called outside the timer. */
  build: (n: number) => T;
  /** The work being measured. */
  work: (input: T) => Promise<unknown>;
  /** The smaller size. */
  small: number;
  /** The larger size, conventionally ten times the smaller. */
  large: number;
  /** Stop as soon as an attempt lands below this. */
  threshold?: number;
  /** How many independent attempts at most. */
  maxAttempts?: number;
  /** Readings per side, of which the cheapest is kept. */
  runs?: number;
  /** Substituted by the tests that check this file itself. */
  measure?: Measurer;
}

/**
 * The ceiling every caller uses. Ten times the input costs about ten times as
 * much linearly and about a hundred times quadratically, so the ceiling has to
 * sit between the two — but between the *measured* figures, not the ideal ones.
 *
 * Forty was set against the ideal ones and sat inside the noise of the thing it
 * measures. Readings from code that had not changed, all of them non-quadratic:
 *
 *   45.65  on a runner building several packages at once — refused a commit for
 *          three days
 *   43.22  on the published branch, which stayed red until this was moved
 *
 * Quadratic work returns about a hundred on every attempt, on any machine, so
 * the discrimination this exists for survives a higher ceiling easily. Sixty
 * leaves roughly a third of margin on each side: above everything non-quadratic
 * yet seen under load, and well below what the square actually costs.
 *
 * Whoever moves this next: the readings above are what it is set against. Do not
 * derive it from ten and a hundred again — that is how it was set to forty.
 */
export const CEILING = 60;

/**
 * A floor under the smaller measurement, so a very fast machine cannot divide
 * by something indistinguishable from zero.
 */
const FLOOR_MS = 0.05;

/** Time one call with the high-resolution clock, in milliseconds. */
export const measureWithClock: Measurer = async (work) => {
  const start = process.hrtime.bigint();
  await work();
  return Number(process.hrtime.bigint() - start) / 1_000_000;
};

/** The cheapest of several readings of the same work at one size. */
async function cheapestOf<T>(
  workload: Workload<T>,
  size: number,
  runs: number,
  measure: Measurer,
): Promise<number> {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < runs; i += 1) {
    const input = workload.build(size);
    best = Math.min(best, await measure(() => workload.work(input)));
  }
  return best;
}

/**
 * How much slower the larger input was than the smaller one, taken as the
 * cheapest ratio observed across attempts.
 */
export async function growthRatio<T>(workload: Workload<T>): Promise<number> {
  const threshold = workload.threshold ?? CEILING;
  const maxAttempts = workload.maxAttempts ?? 3;
  const runs = workload.runs ?? 9;
  const measure = workload.measure ?? measureWithClock;

  await cheapestOf(workload, workload.small, 1, measure); // warm the path

  let best = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const small = Math.max(await cheapestOf(workload, workload.small, runs, measure), FLOOR_MS);
    const large = await cheapestOf(workload, workload.large, runs, measure);
    best = Math.min(best, large / small);
    if (best < threshold) break;
  }
  return best;
}
