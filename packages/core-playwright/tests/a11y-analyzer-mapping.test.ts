// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from 'vitest';

import { mapAxeResults } from '../src/a11y-analyzer.js';

const node = { target: ['span.badge'], html: '<span class="badge">3</span>' };

describe('mapAxeResults', () => {
  it('maps axe violations to findings that are not flagged needs-review', () => {
    const findings = mapAxeResults(
      {
        violations: [
          { id: 'nested-interactive', impact: 'serious', tags: ['wcag2a', 'wcag412'], nodes: [node] },
        ],
        incomplete: [],
      },
      'scan-1',
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe('nested-interactive');
    expect(findings[0]?.needsReview ?? false).toBe(false);
  });

  it('carries the element markup, the rule documentation link and the fix text onto the finding', () => {
    const findings = mapAxeResults(
      {
        violations: [
          {
            id: 'image-alt',
            impact: 'critical',
            tags: ['wcag2a', 'wcag111'],
            helpUrl: 'https://dequeuniversity.com/rules/axe/4.10/image-alt',
            nodes: [{ target: ['img.hero'], html: '<img  class="hero"\n src="a.jpg">', failureSummary: 'Fix any of the following:\n  Element does not have an alt attribute' }],
          },
        ],
        incomplete: [],
      },
      'scan-1',
    );
    expect(findings[0]?.snippet).toBe('<img class="hero" src="a.jpg">');
    expect(findings[0]?.helpUrl).toBe('https://dequeuniversity.com/rules/axe/4.10/image-alt');
    expect(findings[0]?.howToFix).toBe('Fix any of the following: Element does not have an alt attribute');
  });

  it('surfaces axe incomplete items as findings flagged needs-review (recovers dropped contrast)', () => {
    const findings = mapAxeResults(
      {
        violations: [],
        incomplete: [
          { id: 'color-contrast', impact: 'serious', tags: ['wcag2aa', 'wcag143'], nodes: [node] },
        ],
      },
      'scan-1',
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe('color-contrast');
    expect(findings[0]?.needsReview).toBe(true);
    // A question is not a violation: needs-review findings never rank as
    // serious or critical, whatever the rule's own impact is.
    expect(findings[0]?.severity).toBe('minor');
  });

  it('emits both buckets in one pass, tagging only the incomplete ones', () => {
    const findings = mapAxeResults(
      {
        violations: [{ id: 'image-alt', impact: 'critical', tags: ['wcag2a'], nodes: [node] }],
        incomplete: [{ id: 'link-in-text-block', impact: 'serious', tags: ['wcag2a'], nodes: [node] }],
      },
      'scan-1',
    );
    expect(findings).toHaveLength(2);
    const byRule = Object.fromEntries(findings.map((f) => [f.ruleId, f.needsReview ?? false]));
    expect(byRule['image-alt']).toBe(false);
    expect(byRule['link-in-text-block']).toBe(true);
  });

  it('never lets a needs-review finding rank above minor, even for critical rules', () => {
    const findings = mapAxeResults(
      {
        violations: [],
        incomplete: [
          { id: 'aria-hidden-focus', impact: 'critical', tags: ['wcag2a'], nodes: [node] },
          { id: 'color-contrast', impact: 'serious', tags: ['wcag2aa'], nodes: [node] },
          { id: 'label', impact: 'moderate', tags: ['wcag2a'], nodes: [node] },
        ],
      },
      'scan-1',
    );
    expect(findings).toHaveLength(3);
    for (const f of findings) {
      expect(f.needsReview).toBe(true);
      expect(['serious', 'critical']).not.toContain(f.severity);
    }
  });

  it('keeps the rule severity for definite violations', () => {
    const findings = mapAxeResults(
      {
        violations: [{ id: 'color-contrast', impact: 'serious', tags: ['wcag2aa'], nodes: [node] }],
        incomplete: [],
      },
      'scan-1',
    );
    expect(findings[0]?.severity).toBe('serious');
  });
});
