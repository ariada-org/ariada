// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Contract: a leaf that cannot judge (SemanticUnevaluatedError)
// lands in the decision's unevaluated list with its reason — a
// partial run is never reported as clean (issue #1009).

import { describe, expect, it } from 'vitest';

import {
  SemanticUnevaluatedError,
  createRecursiveEvaluator,
  evaluateContentAsync,
  promptProfile,
  type SemanticEvaluator,
} from '../src/index.js';

const throwingLeaf = (reason: string, detail?: string): SemanticEvaluator => ({
  async evaluate() {
    throw new SemanticUnevaluatedError(reason, detail);
  },
});

describe('unevaluated leaf failures surface, never silently clean', () => {
  it('direct leaf: evaluateContentAsync records the classifier reason', async () => {
    const { profile, pack } = promptProfile('contract', 'test-surface', 'Flag any mention of X');
    const decision = await evaluateContentAsync(
      'hello world\nsecond line\n',
      profile,
      [pack],
      throwingLeaf('no-key'),
    );
    expect(decision.findings).toHaveLength(0);
    expect(decision.unevaluated).toHaveLength(1);
    expect(decision.unevaluated?.[0]?.reason).toContain('no-key');
  });

  it('recursive evaluator: reasons and snippet count ride the budget result', async () => {
    const evaluator = createRecursiveEvaluator({
      leaf: throwingLeaf('rate-limited', 'HTTP 429'),
      maxLeafChars: 40,
    });
    const content = `${'alpha beta gamma delta epsilon zeta\n'.repeat(4)}${'second block here now\n'.repeat(4)}`;
    const result = await evaluator.evaluateWithBudget({
      content,
      rule: { id: 'instruction', prompt: 'Flag X', category: 'prompt-policy', action: 'fail' },
    });
    expect(result.hits).toEqual([]);
    expect(result.metrics.chunks).toBeGreaterThan(1);
    expect(result.metrics.unevaluatedSnippets).toBe(result.metrics.chunks);
    expect(result.unevaluatedReasons?.length).toBe(result.metrics.chunks);
    expect(result.unevaluatedReasons?.every((entry) => entry.reason === 'rate-limited')).toBe(true);
  });

  it('recursive evaluator through evaluateContentAsync dedupes reasons', async () => {
    const { profile, pack } = promptProfile('contract', 'test-surface', 'Flag any mention of X');
    const evaluator = createRecursiveEvaluator({
      leaf: throwingLeaf('timeout', 'exceeded 30000ms'),
      maxLeafChars: 40,
    });
    const decision = await evaluateContentAsync(
      `${'alpha beta gamma delta epsilon zeta\n'.repeat(4)}${'second block here now\n'.repeat(4)}`,
      profile,
      [pack],
      evaluator,
    );
    expect(decision.findings).toHaveLength(0);
    expect(decision.unevaluated).toHaveLength(1);
    expect(decision.unevaluated?.[0]?.reason).toContain('timeout');
    expect(decision.unevaluated?.[0]?.reason).toContain('exceeded 30000ms');
  });

  it('non-unevaluated leaf errors still propagate', async () => {
    const { profile, pack } = promptProfile('contract', 'test-surface', 'Flag any mention of X');
    const broken: SemanticEvaluator = {
      async evaluate() {
        throw new Error('boom');
      },
    };
    await expect(
      evaluateContentAsync('hello\n', profile, [pack], broken),
    ).rejects.toThrow('boom');
  });
});
