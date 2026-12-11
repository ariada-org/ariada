// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { buildElementSelector, FINDING_ELEMENTS } from '@ariada-org/core-engine';
import type { AXNode, BackendNodeId, Finding, UnifiedSnapshot } from '@ariada-org/core-engine';
import type { Page } from 'playwright';

import {
  computeContrastFindings,
  contrastForSelectors,
  dropAnsweredContrastQuestions,
} from './contrast.js';

/**
 * Single-pass UnifiedSnapshot capture. One navigation; AXTree, DOM outline,
 * perf metrics, network resources captured in parallel.
 */
export interface SnapshotOptions {
  scanId: string;
  url: string;
  screenshot?: boolean;
  /**
   * Optional hook that runs the full rule library (axe-core) against the live
   * page and returns mapped findings. Injected by the scanner so this package
   * does not take a hard dependency on the rule-library package. When absent or
   * when it throws, capture proceeds with no library findings.
   */
  runAxe?: (page: Page) => Promise<Finding[]>;
  /**
   * Run the computed-style contrast pass (SC 1.4.3) after the snapshot is
   * assembled and merge its definite violations into `axeFindings`. Default on;
   * set `false` to skip (e.g. unit snapshots with no real page styles).
   */
  contrast?: boolean;
}

/**
 *
 */
export async function captureSnapshot(
  page: Page,
  opts: SnapshotOptions,
): Promise<UnifiedSnapshot> {
  const t0 = Date.now();

  const [axResult, domResult, perfResult, shotResult, htmlResult, cookiesResult, axeResult] =
    await Promise.allSettled([
      captureAxTree(page),
      captureDomOutline(page),
      capturePerf(page),
      opts.screenshot === false ? Promise.resolve(undefined) : captureScreenshot(page),
      captureHtml(page),
      captureCookies(page),
      opts.runAxe ? opts.runAxe(page) : Promise.resolve<Finding[]>([]),
    ]);

  const timings: UnifiedSnapshot['timings'] = {
    navigationMs: 0,
    axTreeMs: axResult.status === 'fulfilled' ? axResult.value.elapsedMs : 0,
    domMs: domResult.status === 'fulfilled' ? domResult.value.elapsedMs : 0,
    totalMs: Date.now() - t0,
  };

  const html = htmlResult.status === 'fulfilled' ? htmlResult.value : '';
  const cookies = cookiesResult.status === 'fulfilled' ? cookiesResult.value : [];
  const axeFindings = axeResult.status === 'fulfilled' ? axeResult.value : [];

  const snap: UnifiedSnapshot = {
    scanId: opts.scanId,
    url: opts.url,
    timestamp: Date.now(),
    axTree: axResult.status === 'fulfilled' ? axResult.value.nodes : [],
    domOutline: domResult.status === 'fulfilled' ? domResult.value.nodes : [],
    perfMetrics: perfResult.status === 'fulfilled' ? perfResult.value : {},
    networkResources: [],
    timings,
    html,
    cookies,
    ...(axeFindings.length > 0 ? { axeFindings } : {}),
    ...(shotResult.status === 'fulfilled' && shotResult.value
      ? { screenshot: shotResult.value }
      : {}),
  };

  if (opts.contrast !== false) await applyContrastPass(snap, page);

  return snap;
}

/**
 * Contrast pass (SC 1.4.3): the assembled snapshot now has the DOM outline, so
 * enrich its AX tree with live computed colours and run the bundled analyzer.
 * Merged into axeFindings so it flows to the report exactly like the rule
 * library's output. Never throws (returns [] on failure).
 */
async function applyContrastPass(snap: UnifiedSnapshot, page: Page): Promise<void> {
  const pass = await computeContrastFindings(snap, page);
  if (pass.findings.length > 0) {
    // The rule library and this pass both judge colour contrast; where they
    // name the same element, one violation is reported, not two. The library's
    // wording stays (it carries the rule documentation link).
    const own = await withoutDuplicatesOfLibrary(page, pass.findings, snap.axeFindings ?? []);
    snap.axeFindings = [...(snap.axeFindings ?? []), ...own];
  }

  // CLOSE THE QUESTIONS THE PAGE CAN ANSWER.
  //
  // The rule library hands over elements it could not decide — usually
  // because it cannot resolve what is behind the text — and the page can
  // resolve exactly that. An element whose computed colours clear the
  // threshold is not an open question; it is a compliant element, and
  // reporting it as needing review at serious severity asks something already
  // answered.
  //
  // Measured on this project's own site: eleven such findings, every one
  // compliant, in a run that had the answer the whole time.
  //
  // Each undecided selector is put back to the page in its own dialect. An
  // earlier attempt joined two sets of selectors and could not: the outline
  // says `li:nth-of-type(1) > strong:nth-of-type(1)` where the rule library
  // says `li:nth-child(1) > strong`. Two correct names for one element, and
  // no string comparison will put them together.
  //
  // Anything the page cannot pick out, or that comes back below the
  // threshold, is left exactly as it was: there the question is still open.
  const undecided = (snap.axeFindings ?? []).filter(
    (f) => f.needsReview === true && /contrast/i.test(f.ruleId) && f.element.selector,
  );
  if (undecided.length === 0) return;

  const answers = await contrastForSelectors(
    page,
    undecided.map((f) => f.element.selector as string),
  );
  snap.axeFindings = dropAnsweredContrastQuestions(snap.axeFindings ?? [], answers);
}

/**
 * Drop this pass's contrast findings for elements the rule library already
 * reports as definite contrast violations. Selectors from the two sources are
 * written in different dialects, so each is put to the page and the resulting
 * elements are compared, never the strings. An element that cannot be picked
 * out uniquely is kept: a duplicate is better than a lost finding.
 */
async function withoutDuplicatesOfLibrary(
  page: Page,
  own: readonly Finding[],
  library: readonly Finding[],
): Promise<Finding[]> {
  const libSelectors = library
    .filter((f) => f.ruleId === 'color-contrast' && f.needsReview !== true && f.element.selector && !f.element.selector.includes('>>>'))
    .map((f) => f.element.selector);
  if (libSelectors.length === 0) return [...own];
  try {
    const ownSelectors = own.map((f) => f.element.selector);
    const dup = await page.evaluate(
      ({ ownSel, libSel }) => {
        const one = (sel: string): Element | null => {
          try {
            const all = document.querySelectorAll(sel);
            return all.length === 1 ? (all[0] ?? null) : null;
          } catch {
            return null;
          }
        };
        const libEls = new Set<Element>();
        for (const sel of libSel) {
          const el = one(sel);
          if (el) libEls.add(el);
        }
        return ownSel.map((sel) => {
          const el = sel ? one(sel) : null;
          return el !== null && libEls.has(el);
        });
      },
      { ownSel: ownSelectors, libSel: libSelectors },
    );
    return own.filter((_, i) => dup[i] !== true);
  } catch {
    return [...own];
  }
}

/** Capture the fully-rendered HTML of the page's main frame. */
async function captureHtml(page: Page): Promise<string> {
  try {
    return await page.content();
  } catch {
    return '';
  }
}

/** Capture cookies visible to the page's browser context. */
async function captureCookies(page: Page): Promise<NonNullable<UnifiedSnapshot['cookies']>> {
  try {
    const raw = await page.context().cookies();
    return raw.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      expires: c.expires,
      httpOnly: c.httpOnly,
      secure: c.secure,
      ...(c.sameSite ? { sameSite: c.sameSite } : {}),
    }));
  } catch {
    return [];
  }
}

async function captureAxTree(page: Page): Promise<{ nodes: AXNode[]; elapsedMs: number }> {
  const t0 = Date.now();
  const nodes: AXNode[] = [];

  for (const frame of page.frames()) {
    try {
      const session = await page.context().newCDPSession(frame as unknown as Page);
      try {
        const result = (await session.send('Accessibility.getFullAXTree', {
          depth: -1,
        })) as { nodes?: unknown[] };
        if (Array.isArray(result.nodes)) {
          for (const raw of result.nodes) {
            nodes.push(raw as AXNode);
          }
        }
      } finally {
        await session.detach().catch(() => undefined);
      }
    } catch {
      // Non-chromium browser or detached frame — skip AX capture for this frame.
      // Future: Playwright's page.accessibility.snapshot() fallback for Firefox/WebKit.
    }
  }

  return { nodes, elapsedMs: Date.now() - t0 };
}

interface DomOutlineNode {
  backendNodeId: BackendNodeId;
  nodeName: string;
  selector: string;
  frameId?: string;
  attributes?: Record<string, string>;
}

async function captureDomOutline(
  page: Page,
): Promise<{ nodes: DomOutlineNode[]; elapsedMs: number }> {
  const t0 = Date.now();
  const nodes: DomOutlineNode[] = [];

  let backendIdCounter = 1;
  for (const frame of page.frames()) {
    try {
      const handles = await frame.$$(FINDING_ELEMENTS);
      for (const handle of handles) {
        const meta = await handle
          .evaluate((el) => {
            const attributes: Record<string, string> = {};
            for (const name of el.getAttributeNames()) {
              attributes[name] = el.getAttribute(name) ?? '';
            }
            // Context the text-alternative check cannot see from the element
            // alone: the text an aria-labelledby points at, and whether an
            // ancestor hides the element from assistive technology.
            const labelledby = el.getAttribute('aria-labelledby');
            if (labelledby !== null && labelledby.trim() !== '') {
              attributes['data-ariada-labelledby-text'] = labelledby
                .trim()
                .split(/\s+/)
                .map((id) => el.ownerDocument.getElementById(id)?.textContent?.trim() ?? '')
                .join(' ')
                .trim();
            }
            const hiddenAncestor = el.parentElement?.closest('[aria-hidden="true"]');
            if (hiddenAncestor) attributes['data-ariada-hidden-ancestor'] = 'true';
            // An image with an empty alt is the only thing naming its link or
            // button when the control has no text of its own, no aria-label,
            // aria-labelledby or title. Then the empty alt leaves the control
            // without a name (axe link-name / button-name, WCAG 2.4.4 and 4.1.2).
            const control = el.parentElement?.closest('a[href],button,[role="link"],[role="button"]');
            if (control && el.tagName.toLowerCase() === 'img') {
              const own = (control.textContent ?? '').trim();
              const named =
                own.length > 0 ||
                ['aria-label', 'aria-labelledby', 'title'].some(
                  (a) => (control.getAttribute(a) ?? '').trim().length > 0,
                ) ||
                Array.from(control.querySelectorAll('img[alt], svg title, [aria-label]')).some(
                  (n) => n !== el && ((n.getAttribute('alt') ?? n.getAttribute('aria-label') ?? n.textContent ?? '').trim().length > 0),
                );
              if (!named) attributes['data-ariada-sole-control-content'] = 'true';
            }
            return { nodeName: el.tagName.toLowerCase(), attributes };
          })
          .catch(() => undefined);

        // The name is built by the shared function, handed to the page as
        // itself rather than rebuilt from a string, so a page with a strict
        // content-security policy is scanned like any other.
        const selector = await frame
          .evaluate(buildElementSelector, handle)
          .catch(() => undefined);

        if (!meta || !selector) continue;

        const frameUrl = frame.url();
        nodes.push({
          backendNodeId: backendIdCounter++,
          nodeName: meta.nodeName,
          selector,
          ...(frameUrl !== page.url() ? { frameId: frameUrl } : {}),
          ...(Object.keys(meta.attributes).length > 0 ? { attributes: meta.attributes } : {}),
        });
        await handle.dispose().catch(() => undefined);
      }
    } catch {
      // skip frame
    }
  }

  return { nodes, elapsedMs: Date.now() - t0 };
}

async function capturePerf(page: Page): Promise<Record<string, number>> {
  try {
    const metrics = await page.evaluate(() => {
      const out: Record<string, number> = {};
      const entries = (performance as unknown as {
        getEntriesByType: (type: string) => Array<{
          domContentLoadedEventEnd: number;
          loadEventEnd: number;
          startTime: number;
        }>;
      }).getEntriesByType('navigation');
      const nav = entries[0];
      if (nav) {
        out['domContentLoaded'] = nav.domContentLoadedEventEnd - nav.startTime;
        out['loadEvent'] = nav.loadEventEnd - nav.startTime;
      }
      return out;
    });
    return metrics;
  } catch {
    return {};
  }
}

async function captureScreenshot(page: Page): Promise<Uint8Array | undefined> {
  try {
    const buf = await page.screenshot({ fullPage: false, type: 'png' });
    return new Uint8Array(buf);
  } catch {
    return undefined;
  }
}
