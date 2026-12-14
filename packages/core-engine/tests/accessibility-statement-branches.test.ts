// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Branch pinning for extractStatement in src/domains/accessibility.ts.
//
// The fixture suite in accessibility.test.ts pins only the fail-positive
// branch of each statement rule. These tests pin the branches it does not:
// the navigable-structure gate, the statement-page gate, landmark-role
// navigation, the pass branches of a compliant statement page, and the
// short-list-item branch of the non-conformance rule.

import { describe, expect, it } from 'vitest';

import type { PropertySnapshot } from '../src/domain-contract.js';
import { accessibilityDomain } from '../src/domains/accessibility.js';
import { createSharedWalker } from '../src/shared-walker.js';

function makeSnap(html: string, url = 'http://test.local/'): PropertySnapshot {
  return {
    scanId: 'scan-a11y-statement-branches',
    url,
    timestamp: 0,
    html,
    headers: {},
    cookies: [],
    networkResources: [],
    axTree: [],
    domOutline: [],
    perfMetrics: {},
    timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
  };
}

async function ruleIdsFor(html: string): Promise<Set<string>> {
  const walker = await createSharedWalker({
    snapshot: makeSnap(html),
    domains: [accessibilityDomain],
  });
  const findings = await accessibilityDomain.evaluate(walker.features);
  return new Set(findings.map((f) => f.ruleId));
}

const STATEMENT_RULES = [
  'ariada/statement/conformance-level-declared',
  'ariada/statement/enforcement-procedure-link',
  'ariada/statement/feedback-mechanism-present',
  'ariada/statement/last-revision-date',
  'ariada/statement/methodology-disclosed',
  'ariada/statement/non-conformance-items-listed',
  'ariada/statement/page-link-from-footer',
  'ariada/statement/publication-date-present',
  'ariada/statement/skip-link-from-every-page',
  'ariada/statement/standard-reference',
] as const;

describe('extractStatement — navigable-structure gate', () => {
  it('a fragment with no nav/main/header/footer and no landmark role fires no footer or skip-link flag, but statement rules still run', async () => {
    const html = [
      '<html><head><title>Accessibility Statement</title></head><body>',
      '<h1>Accessibility Statement</h1>',
      '<p>Our website aims to meet accessibility requirements.</p>',
      '</body></html>',
    ].join('');
    const ruleIds = await ruleIdsFor(html);
    expect(ruleIds.has('ariada/statement/page-link-from-footer')).toBe(false);
    expect(ruleIds.has('ariada/statement/skip-link-from-every-page')).toBe(false);
    // Statement-page rules are not gated on navigable structure.
    expect(ruleIds.has('ariada/statement/conformance-level-declared')).toBe(true);
  });

  it('a landmark role alone counts as navigable structure for the footer and skip-link checks', async () => {
    const html = [
      '<html><head><title>Example</title></head><body>',
      '<div role="navigation"><a href="/">Home</a></div>',
      '<p>Welcome.</p>',
      '</body></html>',
    ].join('');
    const ruleIds = await ruleIdsFor(html);
    expect(ruleIds.has('ariada/statement/page-link-from-footer')).toBe(true);
    expect(ruleIds.has('ariada/statement/skip-link-from-every-page')).toBe(true);
  });
});

describe('extractStatement — statement-page gate', () => {
  it('a navigable non-statement page gets footer and skip-link flags but no statement-content flags', async () => {
    const html = [
      '<html><head><title>Products</title></head><body>',
      '<nav><a href="/">Home</a></nav>',
      '<main><h1>Our products</h1><p>Buy things.</p></main>',
      '</body></html>',
    ].join('');
    const ruleIds = await ruleIdsFor(html);
    expect(ruleIds.has('ariada/statement/page-link-from-footer')).toBe(true);
    expect(ruleIds.has('ariada/statement/skip-link-from-every-page')).toBe(true);
    for (const ruleId of STATEMENT_RULES) {
      if (ruleId === 'ariada/statement/page-link-from-footer' || ruleId === 'ariada/statement/skip-link-from-every-page') continue;
      expect(ruleIds.has(ruleId)).toBe(false);
    }
  });

  it('a "#"-less skip-style link does not satisfy the skip-link check', async () => {
    const html = [
      '<html><head><title>Products</title></head><body>',
      '<nav><a href="/main">Skip to content</a><a href="/accessibility">Accessibility</a></nav>',
      '<main><h1>Our products</h1></main>',
      '</body></html>',
    ].join('');
    const ruleIds = await ruleIdsFor(html);
    expect(ruleIds.has('ariada/statement/skip-link-from-every-page')).toBe(true);
    expect(ruleIds.has('ariada/statement/page-link-from-footer')).toBe(false);
  });
});

describe('extractStatement — compliant statement page (pass branches)', () => {
  it('fires none of the ten statement rules', async () => {
    const html = [
      '<html lang="en"><head><title>Accessibility Statement</title></head><body>',
      '<header><nav>',
      '<a href="#main-content">Hoppa till innehållet</a>',
      '<a href="/">Home</a>',
      '</nav></header>',
      '<main id="main-content">',
      '<h1>Accessibility Statement</h1>',
      '<p>This website is partially conformant with WCAG 2.2 Level AA.</p>',
      '<p>We conducted a self-assessment in January 2026.</p>',
      '<ul><li>Some PDF documents lack tagged structure.</li></ul>',
      '<p>Last updated: <time datetime="2026-01-15">15 January 2026</time></p>',
      '<p>Feedback: <a href="tel:+46123456789">call us</a></p>',
      '<p>Enforcement: <a href="https://www.digg.se/enforcement">DIGG</a></p>',
      '<footer><a href="/tillganglighet">Tillgänglighet</a></footer>',
      '</main></body></html>',
    ].join('');
    const ruleIds = await ruleIdsFor(html);
    for (const ruleId of STATEMENT_RULES) {
      expect(ruleIds.has(ruleId)).toBe(false);
    }
  });

  it('partially conformant with only a short list item still fires the non-conformance rule', async () => {
    const html = [
      '<html><head><title>Accessibility Statement</title></head><body>',
      '<main>',
      '<h1>Accessibility Statement</h1>',
      '<p>This website is partially conformant with WCAG 2.2 Level AA.</p>',
      '<p>We self-assessed the site. Last updated: <time datetime="2026-01-15">15 January 2026</time></p>',
      '<ul><li>short</li></ul>',
      '<p><a href="mailto:a11y@example.org">mail</a> <a href="https://digg.se/">enforcement</a></p>',
      '</main></body></html>',
    ].join('');
    const ruleIds = await ruleIdsFor(html);
    expect(ruleIds.has('ariada/statement/non-conformance-items-listed')).toBe(true);
    // Conformance is declared, so that rule must not fire.
    expect(ruleIds.has('ariada/statement/conformance-level-declared')).toBe(false);
  });
});
