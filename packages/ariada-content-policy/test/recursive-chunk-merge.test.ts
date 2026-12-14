// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Branch pinning for mergeBlocksIntoSnippets and the per-snippet handling
// in runLevel (src/recursive.ts), exercised through the public
// createRecursiveEvaluator API.
//
// recursive.test.ts and phase3-tree-recursion.test.ts pin coverage,
// line mapping, recursion, depth-cap and budget behaviour in general.
// These tests pin the specific merge branches: pending lines flushed
// before an oversized block, pending lines flushed when the next block
// would overflow the cap, and budget exhaustion inside a child recursion
// level reached through a single root snippet.

import { describe, expect, it } from 'vitest';

import {
  createRecursiveEvaluator,
  type SemanticEvaluator,
  type SemanticHit,
  type SemanticRequest,
} from '../src/index.js';

function makeTwoKeywordLeaf(first: string, second: string): SemanticEvaluator & { callCount: number } {
  let callCount = 0;
  return {
    get callCount() {
      return callCount;
    },
    evaluate(req: SemanticRequest): Promise<SemanticHit[]> {
      callCount++;
      const keywords = [first.toLowerCase(), second.toLowerCase()];
      const lines = req.content.split(/\r?\n/);
      const hits: SemanticHit[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const lower = line.toLowerCase();
        for (const kw of keywords) {
          const idx = lower.indexOf(kw);
          if (idx !== -1) {
            hits.push({ matchedText: line.slice(idx, idx + kw.length), line: i + 1 });
          }
        }
      }
      return Promise.resolve(hits);
    },
  };
}

const RULE = { id: 'r-branch', prompt: 'Flag', category: 'test', action: 'fail' } as const;

describe('mergeBlocksIntoSnippets — pending flushed before an oversized block', () => {
  it('hits on both sides of the boundary are found at their global lines', async () => {
    // Line 1: small block (becomes pending). Line 2: blank separator.
    // Lines 3-8: one oversized block (no blank lines, > maxLeafChars total).
    const oversizedLines = [
      'oversized filler line number one x',
      'oversized filler line number two x',
      'oversized filler line number three',
      'oversized filler line number four',
      'oversized filler line number five',
      'oversized tail has omega in it',
    ];
    const doc = ['small block alpha here', '', ...oversizedLines].join('\n');

    const leaf = makeTwoKeywordLeaf('alpha', 'omega');
    const rle = createRecursiveEvaluator({ leaf, maxLeafChars: 60 });
    const hits = await rle.evaluate({ content: doc, rule: RULE });

    const alpha = hits.find((h) => h.matchedText.toLowerCase() === 'alpha');
    const omega = hits.find((h) => h.matchedText.toLowerCase() === 'omega');
    expect(alpha?.line).toBe(1);
    expect(omega?.line).toBe(8);
  });
});

describe('mergeBlocksIntoSnippets — next block would overflow the cap', () => {
  it('flushes the pending block and starts a fresh snippet at the overflowing block', async () => {
    // Each block is one line; blocks are separated by blank lines.
    // block1 + block2 would exceed 60 chars joined, so block2 starts a
    // new snippet; block3 then merges with block2.
    const block1 = 'first block alpha filler padding';
    const block2 = 'second block omega filler padding';
    const doc = [
      block1,
      '',
      block2,
      '',
      'third block clean filler xx',
    ].join('\n');
    expect(`${block1}\n${block2}`.length).toBeGreaterThan(60);
    expect(block1.length).toBeLessThanOrEqual(60);
    expect(block2.length).toBeLessThanOrEqual(60);

    const leaf = makeTwoKeywordLeaf('alpha', 'omega');
    const rle = createRecursiveEvaluator({ leaf, maxLeafChars: 60 });
    const result = await rle.evaluateWithBudget({ content: doc, rule: RULE });

    const alpha = result.hits.find((h) => h.matchedText.toLowerCase() === 'alpha');
    const omega = result.hits.find((h) => h.matchedText.toLowerCase() === 'omega');
    expect(alpha?.line).toBe(1);
    expect(omega).toBeDefined();
    // Three blocks, each flushed separately because joining any two
    // pending lines would overflow — the overflow branch must not merge.
    // (Exact remapped line for omega is not asserted: joining blocks
    // drops the blank separator line, which shifts later lines.)
    expect(result.metrics.chunks).toBe(3);
    expect(result.unevaluatedContent).toBe('');
  });
});

describe('runLevel — budget exhausted inside a child recursion level', () => {
  it('a single oversized root snippet that recurses surfaces unevaluated content from the fallback path', async () => {
    const longLine = (label: string) => `${label} ${'padding text fills this line. '.repeat(2)}omega`;
    const doc = [longLine('first'), longLine('second'), longLine('third')].join('\n');
    // Every line is longer than maxLeafChars, so the child level cannot
    // recurse further at maxDepth=2 and must spend the single leaf call.
    expect(longLine('first').length).toBeGreaterThan(40);

    let chunkCalls = 0;
    const chunk = (content: string, _maxLeafChars: number): Array<{ text: string; lineOffset: number }> => {
      chunkCalls++;
      if (chunkCalls === 1) {
        // Root level: one oversized snippet covering the whole document.
        return [{ text: content, lineOffset: 0 }];
      }
      // Child level: one snippet per line.
      return content.split(/\r?\n/).map((text, i) => ({ text, lineOffset: i }));
    };

    const leaf = makeTwoKeywordLeaf('omega', 'unused');
    const rle = createRecursiveEvaluator({
      leaf,
      chunk,
      maxLeafChars: 40,
      maxDepth: 2,
      maxLeafCalls: 1,
    });
    const result = await rle.evaluateWithBudget({ content: doc, rule: RULE });

    expect(leaf.callCount).toBeLessThanOrEqual(1);
    expect(result.metrics.maxDepthReached).toBe(true);
    // Budget was exhausted in the child, so the root never recorded a
    // start index; the fallback tail must still be non-empty.
    expect(result.unevaluatedContent.length).toBeGreaterThan(0);
    expect(result.metrics.unevaluatedRemainder).toBe(result.unevaluatedContent.length);
  });
});
