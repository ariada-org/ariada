// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB)
// SPDX-License-Identifier: EUPL-1.2
//
// Real Chromium, real computed styles. Every element below is one that the
// contrast pass used to report as a serious violation when it was not one:
// text the user never sees, text whose background the pass cannot see, and
// containers that carry no text of their own. A genuine failure sits among them
// and must still be the only serious finding.

import { COLOR_CONTRAST_RULE_ID } from '@ariada-org/core-engine';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { captureSnapshot } from '../src/snapshot.js';

const FALSE_POSITIVES = `
<style>
  body { background: #fff; color: #000; font: 16px/1.5 sans-serif; }
  .pseudo::before { content: "\\201C"; color: #fff; position: absolute; }
  .pseudo::after { content: ""; }
  .hero { background-image: linear-gradient(#000, #000); padding: 8px; }
  .hero p { color: #fff; }
  .overlay-host { position: relative; padding: 8px; }
  .overlay-host::before { content: ""; position: absolute; inset: 0; background: #000; }
  .overlay-host p { position: relative; color: #fff; }
  .covered { position: relative; }
  .cover { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: #000; }
</style>
<p class="pseudo">Text with decorative pseudo content</p>
<div class="hero"><p id="over-image">White text over a dark background image</p></div>
<div class="overlay-host"><p id="over-pseudo">White text over a dark pseudo-element</p></div>
<div class="covered"><p id="under-overlap" style="color:#fff">White text under a dark positioned layer</p><div class="cover"></div></div>
<p id="display-none" style="display:none;color:#fff">hidden by display</p>
<p id="vis-hidden" style="visibility:hidden;color:#fff">hidden by visibility</p>
<p id="opacity-zero" style="opacity:0;color:#fff">hidden by opacity</p>
<p id="zero-size" style="width:0;height:0;overflow:hidden;color:#fff">zero size</p>
<div inert><p id="in-inert" style="color:#fff">inside inert</p></div>
<div aria-hidden="true"><p id="in-aria-hidden" style="color:#fff">inside aria-hidden</p></div>
<button id="disabled-btn" disabled style="color:#ccc;background:#fff">disabled button text</button>
<fieldset disabled><legend style="color:#ccc">disabled group legend</legend><button style="color:#ccc;background:#fff">inside disabled fieldset</button></fieldset>
<span aria-disabled="true" style="color:#ccc">aria-disabled text</span>
<ul><li id="textless" style="color:#fff"><a href="#" style="color:#000">link carries the text</a></li></ul>
`;

const GENUINE = `<p id="genuine" style="color:#999;background:#fff">Genuinely low contrast text</p>`;

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch({ headless: true });
  page = await browser.newPage();
});
afterAll(async () => {
  await browser.close();
});

async function contrastFindings(html: string) {
  await page.setContent(`<!doctype html><html lang="en"><head><title>t</title></head><body>${html}</body></html>`);
  const snap = await captureSnapshot(page, { scanId: 's', url: 'about:blank', screenshot: false });
  return (snap.axeFindings ?? []).filter((f) => f.ruleId === COLOR_CONTRAST_RULE_ID);
}

// The first scan in a fresh Chromium also loads the rule engine and samples
// pixels for the first time. That takes about a second here and has passed five
// seconds on a busy shared runner, so the default limit measured the machine,
// not the contrast pass.
describe('contrast pass: no false serious findings', { timeout: 30_000 }, () => {
  it('reports nothing serious for hidden, inert, text-less and background-ambiguous elements', async () => {
    const findings = await contrastFindings(FALSE_POSITIVES);
    const serious = findings.filter((f) => f.severity === 'serious' || f.severity === 'critical');
    expect(serious.map((f) => f.element.name)).toEqual([]);
  });

  it('never reports hidden, inert or text-less elements at all', async () => {
    const findings = await contrastFindings(FALSE_POSITIVES);
    const names = findings.map((f) => f.element.name ?? '');
    for (const n of ['hidden by', 'zero size', 'inside inert', 'inside aria-hidden', 'link carries the text', 'disabled button text', 'inside disabled fieldset', 'aria-disabled text']) {
      expect(names.filter((x) => x.includes(n))).toEqual([]);
    }
  });

  it('decides text over a dark background image, pseudo-element or layer from the pixels: compliant, not reported', async () => {
    const findings = await contrastFindings(FALSE_POSITIVES);
    const names = findings.map((f) => f.element.name ?? '');
    for (const n of ['over a dark background image', 'dark pseudo-element', 'under a dark positioned layer']) {
      expect(names.filter((x) => x.includes(n))).toEqual([]);
    }
  });

  it('reports white text over a light background image as a definite violation', async () => {
    const findings = await contrastFindings(
      '<style>.l{background-image:linear-gradient(#eee,#eee);padding:8px}</style><div class="l"><p style="color:#fff">White on a pale image</p></div>',
    );
    const f = findings.find((x) => (x.element.name ?? '').includes('White on a pale image'));
    expect(f?.severity).toBe('serious');
    expect(f?.needsReview ?? false).toBe(false);
  });

  it('leaves text over a background that is partly good and partly bad as a needs-review question', async () => {
    const findings = await contrastFindings(
      '<style>.g{background-image:linear-gradient(90deg,#000,#fff);padding:8px;width:400px}</style><div class="g"><p style="color:#888;margin:0">Grey text across a gradient</p></div>',
    );
    const f = findings.find((x) => (x.element.name ?? '').includes('Grey text across a gradient'));
    expect(f?.needsReview).toBe(true);
    expect(f?.severity).toBe('minor');
  });

  it('still reports genuinely low contrast text as exactly one serious finding', async () => {
    const findings = await contrastFindings(GENUINE);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.severity).toBe('serious');
    expect(findings[0]?.needsReview ?? false).toBe(false);
  });

  it('still reports the genuine failure when it sits among the false positives', async () => {
    const findings = await contrastFindings(FALSE_POSITIVES + GENUINE);
    const serious = findings.filter((f) => f.severity === 'serious');
    expect(serious).toHaveLength(1);
    expect(serious[0]?.element.name).toContain('Genuinely low contrast');
  });

  // Regression: a translucent card over a dark page resolved to the card's own
  // RGB with its alpha dropped, so light text on rgba(255,255,255,0.04) measured
  // 2.4:1 and text on a card tinted with its own colour measured 1.00:1.
  const TRANSLUCENT = `
    <style>
      body { background: #0f1115; color: #f4f5f7; }
      .card { background: rgba(255, 255, 255, 0.04); padding: 8px; }
      .card p { color: #a3a9b6; margin: 0; }
      .tint { background: rgba(163, 169, 182, 0.08); padding: 8px; }
      .tint button { background: rgba(163, 169, 182, 0.12); color: #a3a9b6; border: 0; }
      .halfink { color: rgba(244, 245, 247, 0.9); }
    </style>
    <div class="card"><p>Card text on a translucent card</p></div>
    <div class="tint"><button>Copy tinted</button></div>
    <p class="halfink">Slightly transparent text</p>`;

  it('composites translucent backgrounds over what is behind them instead of dropping the alpha', async () => {
    const findings = await contrastFindings(TRANSLUCENT);
    expect(findings.map((f) => `${f.severity}:${f.element.name}:${f.message}`)).toEqual([]);
  });

  it('never reports a serious 1.00:1: a ratio of one is a measurement that cannot be trusted', async () => {
    // A colour function the page cannot be parsed from here (no alpha handling can rescue it).
    const findings = await contrastFindings(
      '<style>body{background:#fff}.x{background:color-mix(in srgb, #777 50%, transparent);color:#777;padding:8px}</style><div class="x"><p style="margin:0;color:#777">Mixed colour text</p></div>',
    );
    const serious = findings.filter((f) => f.severity === 'serious' && /1\.0\d:1/.test(f.message));
    expect(serious).toEqual([]);
  });

  it('still reports low contrast text on a translucent card as a violation', async () => {
    const findings = await contrastFindings(
      '<style>body{background:#fff}.c{background:rgba(0,0,0,0.04);padding:8px}</style><div class="c"><p style="margin:0;color:#aaa">Pale grey on a pale card</p></div>',
    );
    const f = findings.find((x) => (x.element.name ?? '').includes('Pale grey on a pale card'));
    expect(f?.severity).toBe('serious');
  });
});
