// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Rendered-HTML axe smoke report: render the minimal VPAT fixture through
// renderVpatHtml (same fixture and options as tests/self-audit.test.ts),
// parse the resulting document in happy-dom (in-process — no real browser,
// no network), run axe-core over it, and assert zero WCAG 2.2 AA violations.
//
// axe-core captures its window at import time, so it is imported dynamically
// AFTER the happy-dom globals are installed — a static import makes axe see
// an empty document and report phantom violations (document-title,
// html-has-lang, landmark-one-main, page-has-heading-one). Same harness
// shape as packages/wcag-rules-extended/test/supplier-letter-axe.test.ts.
//
// Run separately from the default suite:
//   pnpm test:axe   (vitest.axe.config.ts; tests/axe-zero-violations is
//                    excluded from vitest.config.ts so `pnpm test` stays
//                    fast and plain-Node/offline)
//
// Checks that need a real layout engine (color-contrast) return
// "incomplete" under happy-dom rather than pass/fail. The layout-dependent
// rule ids are pinned in LAYOUT_DEPENDENT_INCOMPLETE below so a new
// incomplete bucket cannot hide a failure silently; every other incomplete
// result fails this test.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Result } from 'axe-core';
import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';

import { renderVpatHtml } from '../../src/render-vpat-html.js';
import type { VpatReport } from '../../src/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WCAG_AA_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;

// Rules that cannot complete without a layout engine. happy-dom has no
// layout, so these land in axe's "incomplete" bucket instead of passing.
const LAYOUT_DEPENDENT_INCOMPLETE = new Set(['color-contrast']);

function loadMinimal(): VpatReport {
  return JSON.parse(
    readFileSync(path.join(__dirname, '..', 'fixtures', 'minimal-vpat-2.5.json'), 'utf-8'),
  ) as VpatReport;
}

function summarise(results: Result[]): string {
  return results
    .map(
      (result) =>
        `[${result.impact ?? 'unknown'}] ${result.id}: ${result.help}\n  nodes: ${result.nodes
          .map((node) => JSON.stringify(node.target))
          .join('; ')}`,
    )
    .join('\n');
}

describe('rendered VPAT HTML — axe-core WCAG 2.2 AA smoke', () => {
  it('has zero axe violations for the minimal fixture (en)', async () => {
    const html = renderVpatHtml(loadMinimal(), {
      locale: 'en',
      generationTimestamp: '2026-05-19T00:00:00Z',
    });

    const window = new Window({ url: 'https://acme.example/' });
    const parsedDocument = window.document;
    parsedDocument.open();
    parsedDocument.write(html);
    parsedDocument.close();

    const g = globalThis as Record<string, unknown>;
    g['window'] = window;
    g['document'] = parsedDocument;
    // Node >= 21 exposes a getter-only global `navigator`; defineProperty
    // (configurable) is the only way to point it at the happy-dom window.
    Object.defineProperty(globalThis, 'navigator', {
      value: window.navigator,
      configurable: true,
      writable: true,
      enumerable: true,
    });
    g['Element'] = window.Element;
    g['HTMLElement'] = window.HTMLElement;
    g['Node'] = window.Node;
    g['MutationObserver'] = window.MutationObserver;

    // DOM sanity first: if these fail, axe saw an empty document (harness issue)
    expect(parsedDocument.title.length, 'document title').toBeGreaterThan(0);
    expect(parsedDocument.documentElement.getAttribute('lang'), 'html lang').toBe('en');
    expect(parsedDocument.querySelector('main'), 'main landmark').not.toBeNull();
    expect(parsedDocument.querySelectorAll('h1'), 'exactly one h1').toHaveLength(1);

    // axe-core captures its window at import time: import AFTER globals are set
    const { default: axe } = await import('axe-core');
    // axe's types are tied to lib.dom's Document; parsedDocument is
    // happy-dom's Document — the same runtime shape axe walks.
    const results = await axe.run(parsedDocument as unknown as Document, {
      runOnly: { type: 'tag', values: [...WCAG_AA_TAGS] },
      resultTypes: ['violations', 'incomplete', 'passes'],
    });

    expect(results.passes.length, 'axe executed rules against the document').toBeGreaterThan(0);
    if (results.violations.length > 0) {
      throw new Error(
        `axe found ${results.violations.length} violation(s):\n${summarise(results.violations)}`,
      );
    }
    expect(results.violations).toEqual([]);

    const unexpectedIncomplete = results.incomplete.filter(
      (result) => !LAYOUT_DEPENDENT_INCOMPLETE.has(result.id),
    );
    expect(
      unexpectedIncomplete.map((result) => result.id),
      `non-layout-dependent incomplete results:\n${summarise(unexpectedIncomplete)}`,
    ).toEqual([]);
  });
});
