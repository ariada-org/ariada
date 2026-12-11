// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
/// <reference lib="dom" />
/**
 * Production contrast pass for the Playwright capture path.
 *
 * The `readComputedContrast` body runs inside `page.evaluate` (browser
 * context), so it uses DOM globals (`document`, `window`, `Element`); the
 * `dom` lib reference above supplies their types for this file only.
 *
 * The bundled `colorContrastAnalyzer` (@ariada-org/core-engine) computes SC
 * 1.4.3 contrast, but only for AX nodes that carry adapter-supplied
 * `__fg` / `__bg` / `__large` colour properties. A plain CDP AX-tree dump has
 * no style data, so without this enrichment the analyzer runs but finds
 * nothing — which is exactly how the reference contrast checks went silent.
 *
 * This module walks the live page's computed styles, patches the assembled
 * snapshot's AX tree with the colour properties, and runs the bundled analyzer
 * — yielding DEFINITE contrast violations (e.g. white-on-white 1:1) rather than
 * only axe's needs-review bucket.
 */
import {
  buildElementSelector,
  colorContrastAnalyzer,
  contrastRatio,
  createNullLogger,
  FINDING_ELEMENTS as CONTRAST_ELEMENTS,
  LARGE_TEXT_RATIO,
  NORMAL_TEXT_RATIO,
  parseColor,
  type AXNode,
  type Finding,
  type UnifiedSnapshot,
} from '@ariada-org/core-engine';
import type { ElementHandle, Page } from 'playwright';

interface ComputedContrast {
  selector: string;
  fg: string;
  bg: string;
  large: boolean;
  text: string;
  /**
   * The background could not be established from the colour alone — a
   * background image or an overlapping layer sits between the text and the
   * opaque colour. A failing ratio here is a question, not a violation.
   */
  review: boolean;
}

/** What the page says about one element it can judge. */
interface InPageMeasure {
  fg: string;
  bg: string;
  large: boolean;
  text: string;
  review: boolean;
}

/**
 * Measure elements inside the page. `null` for an element that is not judged at
 * all: one nobody sees (display:none, visibility:hidden, opacity 0, zero size,
 * inside [inert] or aria-hidden="true", or an inactive control: disabled or
 * aria-disabled, which WCAG 1.4.3 exempts), or one that carries no text of its own
 * (a container whose text belongs to its children, which are measured in their
 * own right). Both used to be reported, and both were false.
 *
 * Runs in the browser: it is serialised and cannot reach anything from this
 * module, so every helper lives inside it. Both passes over a page share it so
 * that the question and its answer are always judged the same way.
 */
function measureInPage(
  arg: { mode: 'all'; selector: string } | { mode: 'list'; selectors: readonly string[] },
): Array<InPageMeasure | null> {
  const TRANSPARENT = 'rgba(0, 0, 0, 0)';
  const isClear = (c: string): boolean => !c || c === TRANSPARENT || c === 'transparent';

  function isSeen(el: Element): boolean {
    if (el.closest('[inert], [aria-hidden="true"]')) return false;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
    const withCheck = el as Element & {
      checkVisibility?: (o: { checkOpacity: boolean; checkVisibilityCSS: boolean }) => boolean;
    };
    if (typeof withCheck.checkVisibility === 'function') {
      return withCheck.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    }
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      const cs = window.getComputedStyle(cur);
      if (cs.display === 'none' || cs.opacity === '0') return false;
      if (cur === el && cs.visibility !== 'visible') return false;
    }
    return true;
  }

  function hasOwnText(el: Element): boolean {
    return Array.from(el.childNodes).some(
      (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim().length > 0,
    );
  }

  function paintsBackground(cs: CSSStyleDeclaration): boolean {
    return !isClear(cs.backgroundColor) || (cs.backgroundImage !== '' && cs.backgroundImage !== 'none');
  }

  type Rgba = [number, number, number, number];

  // rgb()/rgba() in either syntax, as getComputedStyle returns them. Anything
  // else (color(), oklch(), color-mix() kept symbolic) is null: not measurable here.
  function parseRgba(c: string): Rgba | null {
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(c.trim());
    if (!m) return null;
    const a = m[4] === undefined ? 1 : m[5] === '%' ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [parseFloat(m[1]!), parseFloat(m[2]!), parseFloat(m[3]!), Math.min(1, Math.max(0, a))];
  }

  // Source-over: `top` painted on `under` (opaque).
  function over(top: Rgba, under: Rgba): Rgba {
    const a = top[3];
    return [
      top[0] * a + under[0] * (1 - a),
      top[1] * a + under[1] * (1 - a),
      top[2] * a + under[2] * (1 - a),
      1,
    ];
  }

  const rgbString = (c: Rgba): string => `rgb(${Math.round(c[0])}, ${Math.round(c[1])}, ${Math.round(c[2])})`;
  const WHITE: Rgba = [255, 255, 255, 1];

  // Paint the collected translucent layers (outermost last) over an opaque base.
  function flatten(layers: Rgba[], base: Rgba): Rgba {
    let acc = base;
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i]!, acc);
    return acc;
  }

  // Walk up to the first opaque background, remembering every translucent layer
  // on the way: a card at rgba(255,255,255,0.04) over a dark page is a dark card,
  // not a white one. Anything painted that is not a plain colour makes the answer
  // a guess, and a colour we cannot read is a guess too.
  function resolveBackground(el: Element): { bg: string; review: boolean } {
    const layers: Rgba[] = [];
    let review = false;
    const settle = (base: Rgba): string => rgbString(flatten(layers, base));
    for (let cur: Element | null = el; cur; cur = cur.parentElement) {
      const cs = window.getComputedStyle(cur);
      let own: Rgba | null = null;
      if (!isClear(cs.backgroundColor)) {
        own = parseRgba(cs.backgroundColor);
        if (own === null) review = true;
        else if (own[3] > 0) layers.push(own);
      }
      if (cs.backgroundImage !== '' && cs.backgroundImage !== 'none') return { bg: settle(WHITE), review: true };
      for (const pseudo of ['::before', '::after']) {
        const ps = window.getComputedStyle(cur, pseudo);
        const generated = ps.content !== '' && ps.content !== 'none' && ps.content !== 'normal';
        if (generated && (ps.position === 'absolute' || ps.position === 'fixed') && paintsBackground(ps)) {
          return { bg: settle(WHITE), review: true };
        }
      }
      if (own !== null && own[3] >= 1) return { bg: settle(own), review };
    }
    return { bg: settle(WHITE), review };
  }

  // The text colour as painted: a translucent colour is mixed with the background.
  function resolveForeground(color: string, bg: string): { fg: string; review: boolean } {
    const f = parseRgba(color);
    const b = parseRgba(bg);
    if (f === null || b === null) return { fg: color, review: true };
    return { fg: f[3] >= 1 ? color : rgbString(over(f, b)), review: false };
  }

  function luminance(c: Rgba): number {
    const lin = (v: number): number => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  }

  // Text the same colour as its background cannot be read by anyone; if a scan
  // measures that on a page people read, it is the measurement that is broken.
  function isImplausible(fg: string, bg: string): boolean {
    const f = parseRgba(fg);
    const b = parseRgba(bg);
    if (f === null || b === null) return true;
    const l1 = luminance(f);
    const l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05) < 1.05;
  }

  // A positioned layer with a background of its own, above the text's centre.
  function isCovered(el: Element): boolean {
    const box = el.getBoundingClientRect();
    const stack = document.elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    for (const other of stack) {
      if (other === el) return false;
      if (el.contains(other) || other.contains(el)) continue;
      const cs = window.getComputedStyle(other);
      const media = /^(IMG|VIDEO|CANVAS|SVG|PICTURE)$/i.test(other.tagName);
      if (cs.position !== 'static' && (media || paintsBackground(cs))) return true;
    }
    return false;
  }

  // WCAG 1.4.3 exempts text in an inactive user-interface component.
  function isInactive(el: Element): boolean {
    return el.matches(':disabled, [aria-disabled="true"]') || el.closest('fieldset:disabled, [aria-disabled="true"]') !== null;
  }

  function measure(el: Element): InPageMeasure | null {
    if (!hasOwnText(el) || !isSeen(el) || isInactive(el)) return null;
    const cs = window.getComputedStyle(el);
    const sizePx = parseFloat(cs.fontSize || '16');
    const weight = parseInt(cs.fontWeight || '400', 10);
    const { bg, review } = resolveBackground(el);
    const { fg, review: fgReview } = resolveForeground(cs.color, bg);
    return {
      fg,
      bg,
      large: sizePx >= 24 || (sizePx >= 18.66 && weight >= 700),
      text: (el.textContent ?? '').trim().slice(0, 80),
      review: review || fgReview || isImplausible(fg, bg) || isCovered(el),
    };
  }

  if (arg.mode === 'all') return Array.from(document.querySelectorAll(arg.selector)).map(measure);

  return arg.selectors.map((selector) => {
    let matches: Element[];
    try {
      matches = Array.from(document.querySelectorAll(selector));
    } catch {
      return null;
    }
    // Exactly one, or the answer is about some other element as much as this.
    return matches.length === 1 ? measure(matches[0]!) : null;
  });
}

/** How many undecided elements per page are settled by looking at the pixels. */
const PIXEL_BUDGET = 80;

/** Hides the text of the element under test so only what is behind it is rendered. */
const PROBE_CSS =
  '[data-ariada-probe], [data-ariada-probe] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration: none !important; caret-color: transparent !important; }';

/** What the rendered pixels behind a piece of text say about its contrast. */
export interface PixelVerdict {
  /** pass: even the worst of the background pixels clears the threshold. fail: even the best does not. */
  status: 'pass' | 'fail' | 'mixed';
  /** A representative background colour for the verdict (the worst for pass, the median for fail). */
  bg: string;
}

/**
 * Settle an element whose background the computed styles cannot name (an image,
 * a gradient, an overlapping layer) by looking at it: render it with its text
 * made transparent, and measure the contrast of the real text colour against
 * the pixels that were behind the text.
 *
 * `pass` and `fail` are decisions; `mixed` (some background pixels pass and
 * some fail, so a human has to judge) and any error return a non-decision, and
 * the finding stays a question. Never throws.
 */
export async function pixelVerdict(
  page: Page,
  handle: ElementHandle<Element>,
  fg: string,
  large: boolean,
): Promise<PixelVerdict | null> {
  const fgRgb = parseColor(fg);
  if (fgRgb === null) return null;
  const threshold = large ? LARGE_TEXT_RATIO : NORMAL_TEXT_RATIO;
  try {
    const clip = await handle.evaluate((el) => {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const box = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType !== Node.TEXT_NODE || (node.textContent ?? '').trim() === '') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of Array.from(range.getClientRects())) {
          if (r.width < 1 || r.height < 1) continue;
          box.l = Math.min(box.l, r.left);
          box.t = Math.min(box.t, r.top);
          box.r = Math.max(box.r, r.right);
          box.b = Math.max(box.b, r.bottom);
        }
      }
      if (!Number.isFinite(box.l)) return null;
      const x = Math.max(0, box.l);
      const y = Math.max(0, box.t);
      return { x, y, width: Math.min(box.r - x, 600), height: Math.min(box.b - y, 160) };
    });
    if (clip === null || clip.width < 2 || clip.height < 2) return null;

    await page.evaluate((css) => {
      // A constructed stylesheet is not subject to the page's style-src, which a
      // strict policy (no 'unsafe-inline') would apply to an injected <style>.
      if (!(window as unknown as { __ariadaProbe?: boolean }).__ariadaProbe) {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        (window as unknown as { __ariadaProbe?: boolean }).__ariadaProbe = true;
      }
    }, PROBE_CSS);
    // Setting an attribute is not an inline style; the policy does not see it.
    await handle.evaluate((el) => el.setAttribute('data-ariada-probe', ''));
    let png: Buffer;
    try {
      png = await page.screenshot({ clip, animations: 'disabled', timeout: 5000 });
    } finally {
      await handle.evaluate((el) => el.removeAttribute('data-ariada-probe')).catch(() => undefined);
    }

    // Decode in the page (no image library needed here). createImageBitmap on a
    // Blob is not subject to the page's content-security policy.
    const pixels = await page.evaluate(async (b64: string) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      const ctx2d = canvas.getContext('2d');
      if (ctx2d === null) return null;
      ctx2d.drawImage(bmp, 0, 0);
      return Array.from(ctx2d.getImageData(0, 0, canvas.width, canvas.height).data);
    }, png.toString('base64'));
    if (pixels === null) return null;

    const ratios: Array<{ ratio: number; rgb: [number, number, number] }> = [];
    for (let i = 0; i < pixels.length; i += 4) {
      const rgb: [number, number, number] = [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0];
      ratios.push({ ratio: contrastRatio(fgRgb, rgb), rgb });
    }
    if (ratios.length === 0) return null;
    ratios.sort((a, b) => a.ratio - b.ratio);
    // Ignore the lowest 2 % so one anti-aliased pixel cannot decide the verdict.
    const at = (q: number) => ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * q))]!;
    const worst = at(0.02);
    const best = at(0.98);
    const colour = (v: { rgb: [number, number, number] }) => `rgb(${v.rgb.join(', ')})`;
    if (worst.ratio >= threshold) return { status: 'pass', bg: colour(worst) };
    if (best.ratio < threshold) return { status: 'fail', bg: colour(at(0.5)) };
    return { status: 'mixed', bg: colour(worst) };
  } catch {
    return null;
  }
}

/**
 * Pull computed-style foreground/background/large-text for every textual or
 * interactive element, keyed by a selector that matches the DOM outline's
 * selector convention (so the records can be joined to AX nodes).
 */
async function readComputedContrast(page: Page): Promise<ComputedContrast[]> {
  // The selector is the key these records are joined to the DOM outline by, so
  // it has to be built by the same function the outline used. Naming the
  // elements here, from their handles, is what keeps the two in step — a second
  // implementation would drift and the join would quietly stop matching,
  // dropping every contrast finding without an error anywhere.
  const handles = await page.$$(CONTRAST_ELEMENTS);
  const selectors = await Promise.all(
    handles.map((handle) =>
      page
        .mainFrame()
        .evaluate(buildElementSelector, handle)
        .catch(() => undefined),
    ),
  );

  // Read in the same query order the handles above were taken in, so record
  // and name line up by position. A null is an element that is not judged.
  const styles = await page.evaluate(measureInPage, { mode: 'all' as const, selector: CONTRAST_ELEMENTS });

  // An element whose background is an image or an overlap is undecided on
  // colours alone. Look at the pixels behind its text and decide it where the
  // pixels are unambiguous; what stays mixed remains a question for a human.
  let budget = PIXEL_BUDGET;
  for (const [i, style] of styles.entries()) {
    const handle = handles[i];
    if (!style || !style.review || !handle || budget <= 0) continue;
    budget -= 1;
    const verdict = await pixelVerdict(page, handle, style.fg, style.large);
    if (verdict && verdict.status !== 'mixed') {
      style.bg = verdict.bg;
      style.review = false;
    }
  }
  await Promise.all(handles.map((handle) => handle.dispose().catch(() => undefined)));

  const out: ComputedContrast[] = [];
  for (const [i, style] of styles.entries()) {
    const selector = selectors[i];
    if (selector && style) out.push({ selector, ...style });
  }
  return out;
}

/**
 * Return a NEW snapshot whose AX tree is augmented with synthetic nodes
 * carrying `__fg` / `__bg` / `__large` for every DOM-outline node that matched
 * a computed-style record. Does not mutate the input.
 */
export async function enrichSnapshotWithComputedContrast(
  snapshot: UnifiedSnapshot,
  page: Page,
  precomputed?: ComputedContrast[],
): Promise<UnifiedSnapshot> {
  const computed = precomputed ?? await readComputedContrast(page);
  const bySelector = new Map<string, ComputedContrast>();
  for (const c of computed) bySelector.set(c.selector, c);

  const extraNodes: AXNode[] = [];
  let synthId = 1_000_000;
  for (const dom of snapshot.domOutline) {
    const hit = bySelector.get(dom.selector);
    if (!hit) continue;
    extraNodes.push({
      nodeId: `synth-${synthId++}`,
      backendDOMNodeId: dom.backendNodeId,
      role: { type: 'role', value: dom.nodeName },
      name: { type: 'computedString', value: hit.text },
      properties: [
        { name: '__fg', value: { type: 'string', value: hit.fg } },
        { name: '__bg', value: { type: 'string', value: hit.bg } },
        { name: '__large', value: { type: 'boolean', value: hit.large } },
        { name: '__selector', value: { type: 'string', value: dom.selector } },
        ...(hit.review ? [{ name: '__review', value: { type: 'boolean' as const, value: true } }] : []),
      ],
    });
  }

  return { ...snapshot, axTree: [...snapshot.axTree, ...extraNodes] };
}

/**
 * Ask the page about specific selectors, in the dialect they were written in.
 *
 * The first attempt at closing undecided findings tried to join two sets of
 * selectors, and they are not the same language: the outline says
 * `li:nth-of-type(1) > strong:nth-of-type(1)` where the rule library says
 * `li:nth-child(1) > strong`. Two correct selectors for one element, and no
 * string comparison will ever put them together.
 *
 * So there is no join. Each undecided selector is handed back to the page that
 * produced it, and the page says what the element's colours are. A selector
 * that matches nothing, or more than one thing, gets no answer — a question
 * about an element we cannot pick out is still open.
 */
export async function contrastForSelectors(
  page: Page,
  selectors: readonly string[],
): Promise<Map<string, { fg: string; bg: string; large: boolean }>> {
  const answers = new Map<string, { fg: string; bg: string; large: boolean }>();
  if (selectors.length === 0) return answers;

  const raw = await page.evaluate(measureInPage, { mode: 'list' as const, selectors });

  // An element whose background is a guess gets no answer from the colours
  // alone. Where the pixels behind the text are unambiguous they answer it;
  // otherwise the question stays open rather than being closed on a colour
  // that is not what the user sees.
  let budget = PIXEL_BUDGET;
  for (const [i, entry] of raw.entries()) {
    const selector = selectors[i];
    if (selector === undefined || !entry) continue;
    if (!entry.review) {
      answers.set(selector, { fg: entry.fg, bg: entry.bg, large: entry.large });
      continue;
    }
    if (budget <= 0) continue;
    budget -= 1;
    const handles = await page.$$(selector).catch(() => []);
    const handle = handles.length === 1 ? handles[0] : undefined;
    if (handle) {
      const verdict = await pixelVerdict(page, handle, entry.fg, entry.large);
      if (verdict?.status === 'pass') answers.set(selector, { fg: entry.fg, bg: verdict.bg, large: entry.large });
    }
    await Promise.all(handles.map((h) => h.dispose().catch(() => undefined)));
  }
  return answers;
}

/** What the computed-colour pass found, and which elements it was able to judge. */
export interface ComputedContrastPass {
  /** Elements whose ratio misses the threshold. */
  findings: Finding[];
  /**
   * Selectors the browser resolved a foreground and background for.
   *
   * This set is the point. The rule library hands us elements it could not
   * decide, and this pass decides them — but it returns only the failures, so
   * "resolved and compliant" used to be indistinguishable from "could not
   * resolve", and an undecided finding could never be closed. Measured on this
   * project's own site: eleven questions at serious severity for which the
   * answer had already been obtained in the same run and thrown away.
   */
  resolved: Set<string>;
  /** Of those, the ones that failed — by selector, so the two sets subtract. */
  failed: Set<string>;
}

/**
 * Enrich the assembled snapshot with live computed-style colours and run the
 * bundled contrast analyzer. Never throws — a contrast pass failure must not
 * fail the whole capture; it returns an empty pass instead.
 */
export async function computeContrastFindings(
  snapshot: UnifiedSnapshot,
  page: Page,
): Promise<ComputedContrastPass> {
  try {
    const computed = await readComputedContrast(page);
    const resolved = new Set(computed.map((c) => c.selector));
    const enriched = await enrichSnapshotWithComputedContrast(snapshot, page, computed);
    const findings = await colorContrastAnalyzer.analyze({
      snapshot: enriched,
      page,
      logger: createNullLogger(),
    });

    // The analyzer names its element by backend node id; the outline is what
    // turns that back into the selector the rule library speaks.
    const selectorByBackendId = new Map<number, string>();
    for (const dom of snapshot.domOutline) selectorByBackendId.set(dom.backendNodeId, dom.selector);
    const failed = new Set<string>();
    for (const finding of findings) {
      const id = finding.element.backendNodeId;
      const selector = id === undefined ? undefined : selectorByBackendId.get(id);
      if (selector !== undefined) failed.add(selector);
    }

    return { findings, resolved, failed };
  } catch {
    return { findings: [], resolved: new Set(), failed: new Set() };
  }
}

/**
 * Drop the undecided contrast findings the page has now answered in the
 * affirmative, and keep every other finding untouched.
 *
 * Pure, and separate from the capture, because this is the part worth being
 * sure of: it decides what a report does not say. Over-removal is the failure
 * that matters — a finding dropped is a finding nobody sees again — so the
 * conditions are all conjunctive and the default is to keep.
 */
export function dropAnsweredContrastQuestions(
  findings: readonly Finding[],
  answers: ReadonlyMap<string, { fg: string; bg: string; large: boolean }>,
): Finding[] {
  const cleared = new Set<string>();
  for (const [selector, colours] of answers) {
    const fg = parseColor(colours.fg);
    const bg = parseColor(colours.bg);
    if (fg === null || bg === null) continue;
    const threshold = colours.large ? LARGE_TEXT_RATIO : NORMAL_TEXT_RATIO;
    if (contrastRatio(fg, bg) + 1e-9 >= threshold) cleared.add(selector);
  }
  if (cleared.size === 0) return [...findings];

  return findings.filter(
    (f) =>
      !(
        f.needsReview === true &&
        /contrast/i.test(f.ruleId) &&
        typeof f.element.selector === 'string' &&
        cleared.has(f.element.selector)
      ),
  );
}
