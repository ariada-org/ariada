// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB)
// SPDX-License-Identifier: EUPL-1.2
//
// What this guards, and why it exists.
//
// The neighbouring tests decide by a ratio rather than by a duration, so that a
// slow machine moves both sides together and stops deciding anything. That is
// right, and it was not sufficient: on 2026-09-13 the ratio came back at 45.65
// against a ceiling of 40 for a detector nobody had touched. The same commit
// carried a passing result from the same workflow eight seconds earlier — the
// run that happened to get a quieter share of the runner. The red one refused
// the commit for three days with fifty-one transfers queued behind it.
//
// Contention can only ever make a reading slower, so the answer at both levels
// is to keep the cheapest observation. The readings per side already did that.
// The ratio did not, and a quotient of two noisy numbers is noisier than
// either.
//
// A repeat cannot be checked by running it on a loaded machine and hoping, so
// the clock is substituted here and the readings are dictated. Without the
// repeat, the first test below returns the inflated reading and fails — which
// is the whole reason the measurement moved out of the test file it serves.
//
// The inflated reading is written relative to the ceiling, not as a number.
// It used to be 45 against a ceiling of 40; when the ceiling moved to 60 the
// 45 fell under it, the loop stopped at the first attempt as designed, and this
// test went red for a change that made the measurement better. A test about
// "one reading over the ceiling" must not carry its own private ceiling.

import { describe, expect, it } from 'vitest';

import { growthRatio, CEILING, type Measurer } from '../support/growth-ratio.js';

/** One reading just over the ceiling, whatever the ceiling is today. */
const ABOVE_CEILING = CEILING + 5;

/**
 * A clock that reads from a script instead of from the machine.
 *
 * Runs out loudly rather than repeating its last value: a measurer that
 * silently keeps answering would let a test assert over readings it never
 * described.
 */
function scripted(readings: number[]): { measure: Measurer; remaining: () => number } {
  let i = 0;
  const measure: Measurer = async (work) => {
    await work();
    const ms = readings[i];
    if (ms === undefined) throw new Error(`the script ran out after ${i} readings`);
    i += 1;
    return ms;
  };
  return { measure, remaining: () => readings.length - i };
}

/** One reading per side, so the script reads as the attempts it describes. */
const makeWorkload = (readings: number[], maxAttempts = 3) => {
  const { measure, remaining } = scripted(readings);
  return {
    workload: {
      build: (n: number) => n,
      work: async () => undefined,
      small: 1_500,
      large: 15_000,
      runs: 1,
      maxAttempts,
      measure,
    },
    remaining,
  };
};

describe('the ratio is the cheapest attempt, not the first', () => {
  it('ignores an attempt that contention inflated', async () => {
    // Reading order: one warm-up, then small and large per attempt.
    //   warm-up 1 · attempt one 1 / over the ceiling · attempt two 1 / 10
    // A single attempt answers over the ceiling and refuses the commit. Two
    // answer 10.
    const { workload } = makeWorkload([1, 1, ABOVE_CEILING, 1, 10]);
    expect(await growthRatio(workload)).toBeCloseTo(10);
  });

  it('stops as soon as an attempt answers below the ceiling', async () => {
    // An unloaded machine must pay exactly what it paid before the repeat was
    // added: warm-up plus one attempt, and nothing more.
    const { workload, remaining } = makeWorkload([1, 1, 10, 999, 999, 999, 999]);
    expect(await growthRatio(workload)).toBeCloseTo(10);
    expect(remaining()).toBe(4);
  });

  it('still reports quadratic work, which is red on every attempt', async () => {
    // The guard keeps its teeth: a detector that backtracks returns about a
    // hundred however many times it is asked.
    const { workload } = makeWorkload([1, 1, 110, 1, 98, 1, 104]);
    expect(await growthRatio(workload)).toBeGreaterThan(CEILING);
  });

  it('does not divide by a measurement indistinguishable from zero', async () => {
    // A machine fast enough to read zero on the smaller side would otherwise
    // produce an infinite ratio and a failure that means nothing. The floor is
    // 0.05 ms, so 4 ms over it is 80.
    const { workload } = makeWorkload([0, 0, 4, 0, 4, 0, 4]);
    expect(await growthRatio(workload)).toBeCloseTo(80);
  });

  it('runs out loudly when asked for more readings than it was given', async () => {
    const { workload } = makeWorkload([1, 1], 3);
    await expect(growthRatio(workload)).rejects.toThrow(/ran out/);
  });
});
