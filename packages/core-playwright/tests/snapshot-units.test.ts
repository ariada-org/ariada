// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { Window } from 'happy-dom';
import type { Page } from 'playwright';
import { describe, expect, it } from 'vitest';

import { captureSnapshot } from '../src/snapshot.js';

interface ElementSpec {
  tagName: string;
  attributes?: Record<string, string>;
  text?: string;
}

interface FrameSpec {
  url: string;
  elements: ElementSpec[];
}

interface PageSpec {
  pageUrl: string;
  frames: FrameSpec[];
  axNodes?: unknown[];
  axThrows?: boolean;
  perf?: Record<string, number> | (() => never);
  screenshot?: Uint8Array | (() => never);
  html?: string;
  cookies?: unknown[];
}

/** Build a real document from the element specs.
 *
 *  The elements are real so that naming them exercises the naming function
 *  rather than a stand-in for it: a stub that answers whatever is asked would
 *  agree with any convention, including a broken one. */
function makeDocument(spec: FrameSpec): Document {
  const window = new Window({ url: spec.url });
  const doc = window.document as unknown as Document;
  for (const el of spec.elements) {
    const node = doc.createElement(el.tagName.toLowerCase());
    for (const [name, value] of Object.entries(el.attributes ?? {})) {
      node.setAttribute(name, value);
    }
    if (el.text !== undefined) node.textContent = el.text;
    doc.body.append(node);
  }
  return doc;
}

function makeFrame(spec: FrameSpec): unknown {
  const doc = makeDocument(spec);
  const elements = Array.from(doc.body.children);
  return {
    url: (): string => spec.url,
    async $$(selector: string): Promise<unknown[]> {
      return elements
        .filter((el) => el.matches(selector))
        .map((el) => ({
          async evaluate<T>(fn: (node: Element) => T): Promise<T> {
            return fn(el);
          },
          async dispose(): Promise<void> {
            // noop
          },
        }));
    },
    async evaluate<T>(fn: (node: Element) => T, handle: { evaluate: (f: (n: Element) => T) => Promise<T> }): Promise<T> {
      return handle.evaluate(fn);
    },
  };
}

function makePage(spec: PageSpec): Page {
  const frames = spec.frames.map(makeFrame);
  const fake = {
    url: (): string => spec.pageUrl,
    frames(): unknown[] {
      return frames;
    },
    async content(): Promise<string> {
      return spec.html ?? '<html></html>';
    },
    context(): {
      newCDPSession: () => Promise<unknown>;
      cookies: () => Promise<unknown[]>;
    } {
      return {
        cookies: async (): Promise<unknown[]> => spec.cookies ?? [],
        newCDPSession: async (): Promise<unknown> => {
          if (spec.axThrows) throw new Error('no cdp');
          return {
            async send(method: string): Promise<{ nodes?: unknown[] }> {
              if (method === 'Accessibility.getFullAXTree') {
                return { nodes: spec.axNodes ?? [] };
              }
              return {};
            },
            async detach(): Promise<void> {
              // noop
            },
          };
        },
      };
    },
    async evaluate(): Promise<Record<string, number>> {
      if (typeof spec.perf === 'function') return spec.perf();
      return spec.perf ?? {};
    },
    async screenshot(): Promise<Uint8Array> {
      if (typeof spec.screenshot === 'function') return spec.screenshot();
      return spec.screenshot ?? new Uint8Array([137, 80, 78, 71]);
    },
  };
  return fake as unknown as Page;
}

describe('captureSnapshot — AX tree', () => {
  it('collects AX nodes returned by the CDP session', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
      axNodes: [
        { nodeId: '1', role: { type: 'role', value: 'WebArea' } },
        { nodeId: '2', role: { type: 'role', value: 'heading' } },
      ],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.axTree).toHaveLength(2);
    expect(snap.axTree[0]?.nodeId).toBe('1');
  });

  it('yields an empty AX tree when CDP session creation throws', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
      axThrows: true,
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.axTree).toEqual([]);
  });

  it('tolerates an absent nodes payload from CDP', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.axTree).toEqual([]);
  });
});

describe('captureSnapshot — image text-alternative context', () => {
  async function outlineOf(elements: ElementSpec[]): Promise<Record<string, string>> {
    const page = makePage({ pageUrl: 'http://test/', frames: [{ url: 'http://test/', elements }] });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    return snap.domOutline.find((n) => n.nodeName === 'img')?.attributes ?? {};
  }

  it('keeps an empty alt attribute', async () => {
    expect(await outlineOf([{ tagName: 'IMG', attributes: { alt: '' } }])).toHaveProperty('alt', '');
  });

  it('records the text an aria-labelledby points at', async () => {
    const attrs = await outlineOf([
      { tagName: 'IMG', attributes: { 'aria-labelledby': 'cap' } },
      { tagName: 'SPAN', attributes: { id: 'cap' }, text: 'A caption' },
    ]);
    expect(attrs['data-ariada-labelledby-text']).toBe('A caption');
  });

  it('records an empty resolution when aria-labelledby points at nothing', async () => {
    const attrs = await outlineOf([{ tagName: 'IMG', attributes: { 'aria-labelledby': 'gone' } }]);
    expect(attrs['data-ariada-labelledby-text']).toBe('');
  });

  async function soleFlag(html: string): Promise<string | undefined> {
    const window = new Window({ url: 'http://test/' });
    const doc = window.document as unknown as Document;
    doc.body.innerHTML = html;
    const img = doc.querySelector('img') as Element;
    const frame = {
      url: (): string => 'http://test/',
      async $$(): Promise<unknown[]> {
        return [{ evaluate: async <T>(fn: (n: Element) => T): Promise<T> => fn(img), dispose: async (): Promise<void> => undefined }];
      },
      async evaluate<T>(fn: (n: Element) => T): Promise<T> {
        return fn(img);
      },
    };
    const page = makePage({ pageUrl: 'http://test/', frames: [] });
    (page as unknown as { frames: () => unknown[] }).frames = () => [frame];
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    return snap.domOutline[0]?.attributes?.['data-ariada-sole-control-content'];
  }

  it('marks an empty-alt image that is all of a link', async () => {
    expect(await soleFlag('<a href="/"><img src="x.jpg" alt=""></a>')).toBe('true');
  });

  it('does not mark an image when the link has its own text', async () => {
    expect(await soleFlag('<a href="/"><img src="x.jpg" alt=""> Home</a>')).toBeUndefined();
  });

  it('does not mark an image when the link has an aria-label', async () => {
    expect(await soleFlag('<a href="/" aria-label="Home"><img src="x.jpg" alt=""></a>')).toBeUndefined();
  });

  it('does not mark a free-standing decorative image', async () => {
    expect(await soleFlag('<div><img src="x.jpg" alt=""></div>')).toBeUndefined();
  });

  it('marks an image inside an aria-hidden ancestor', async () => {
    const window = new Window({ url: 'http://test/' });
    const doc = window.document as unknown as Document;
    doc.body.innerHTML = '<div aria-hidden="true"><img src="x.jpg"></div>';
    const img = doc.querySelector('img') as Element;
    const frame = {
      url: (): string => 'http://test/',
      async $$(): Promise<unknown[]> {
        return [{ evaluate: async <T>(fn: (n: Element) => T): Promise<T> => fn(img), dispose: async (): Promise<void> => undefined }];
      },
      async evaluate<T>(fn: (n: Element) => T): Promise<T> {
        return fn(img);
      },
    };
    const page = makePage({ pageUrl: 'http://test/', frames: [] });
    (page as unknown as { frames: () => unknown[] }).frames = () => [frame];
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.domOutline[0]?.attributes?.['data-ariada-hidden-ancestor']).toBe('true');
  });
});

describe('captureSnapshot — DOM outline selectors', () => {
  it('prefers an id-based selector when the element has an id', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [
        { url: 'http://test/', elements: [{ tagName: 'H1', attributes: { id: 'title' } }] },
      ],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    const node = snap.domOutline.find((n) => n.nodeName === 'h1');
    expect(node?.selector).toBe('h1#title');
  });

  it('falls back to the first class when no id is present', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [
        {
          url: 'http://test/',
          elements: [{ tagName: 'BUTTON', attributes: { class: 'primary big' } }],
        },
      ],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    const node = snap.domOutline.find((n) => n.nodeName === 'button');
    expect(node?.selector).toBe('button.primary');
  });

  it('falls back to nth-of-type when neither id nor class is present', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [{ tagName: 'P' }] }],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    const node = snap.domOutline.find((n) => n.nodeName === 'p');
    expect(node?.selector).toBe('p:nth-of-type(1)');
  });

  it('assigns sequential backendNodeId values across the outline', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [
        {
          url: 'http://test/',
          elements: [{ tagName: 'H1' }, { tagName: 'P' }, { tagName: 'A' }],
        },
      ],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.domOutline.map((n) => n.backendNodeId)).toEqual([1, 2, 3]);
  });

  it('tags elements in a child frame with the frame url as frameId', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [
        { url: 'http://test/', elements: [{ tagName: 'H1' }] },
        { url: 'http://test/iframe/', elements: [{ tagName: 'P' }] },
      ],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    const mainNode = snap.domOutline.find((n) => n.nodeName === 'h1');
    const childNode = snap.domOutline.find((n) => n.nodeName === 'p');
    expect(mainNode?.frameId).toBeUndefined();
    expect(childNode?.frameId).toBe('http://test/iframe/');
  });
});

describe('captureSnapshot — metrics and resilience', () => {
  it('passes through navigation perf metrics from page.evaluate', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
      perf: { domContentLoaded: 12, loadEvent: 34 },
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.perfMetrics).toEqual({ domContentLoaded: 12, loadEvent: 34 });
  });

  it('yields empty perf metrics when page.evaluate throws', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
      perf: () => {
        throw new Error('eval blocked');
      },
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.perfMetrics).toEqual({});
  });

  it('omits the screenshot when capture throws', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
      screenshot: () => {
        throw new Error('screenshot failed');
      },
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.screenshot).toBeUndefined();
  });

  it('always starts with empty networkResources', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.networkResources).toEqual([]);
  });

  it('echoes scanId and url onto the snapshot and records a timestamp', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
    });
    const before = Date.now();
    const snap = await captureSnapshot(page, { scanId: 'scan-42', url: 'http://example/' });
    expect(snap.scanId).toBe('scan-42');
    expect(snap.url).toBe('http://example/');
    expect(snap.timestamp).toBeGreaterThanOrEqual(before);
    expect(snap.timings.navigationMs).toBe(0);
    expect(snap.timings.totalMs).toBeGreaterThanOrEqual(0);
  });
});

describe('captureSnapshot — rich capture fields', () => {
  it('records the rendered HTML from the page', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
      html: '<html lang="en"><body><h1>Hi</h1></body></html>',
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.html).toContain('<h1>Hi</h1>');
  });

  it('records cookies visible to the browser context', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
      cookies: [{ name: 'sid', value: 'abc', domain: 'test', path: '/', sameSite: 'Lax' }],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.cookies).toHaveLength(1);
    expect(snap.cookies?.[0]?.name).toBe('sid');
    expect(snap.cookies?.[0]?.sameSite).toBe('Lax');
  });

  it('carries rule-library findings produced by the injected runAxe hook', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
    });
    const snap = await captureSnapshot(page, {
      scanId: 's',
      url: 'http://test/',
      runAxe: async () => [
        {
          id: 'f1',
          scanId: 's',
          domain: 'accessibility',
          ruleId: 'color-contrast',
          severity: 'serious',
          element: { selector: 'p' },
          message: 'contrast',
        },
      ],
    });
    expect(snap.axeFindings).toHaveLength(1);
    expect(snap.axeFindings?.[0]?.ruleId).toBe('color-contrast');
  });

  it('omits axeFindings and survives when runAxe throws', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
    });
    const snap = await captureSnapshot(page, {
      scanId: 's',
      url: 'http://test/',
      runAxe: async () => {
        throw new Error('axe blew up');
      },
    });
    expect(snap.axeFindings).toBeUndefined();
  });

  it('leaves axeFindings absent when no runAxe hook is given', async () => {
    const page = makePage({
      pageUrl: 'http://test/',
      frames: [{ url: 'http://test/', elements: [] }],
    });
    const snap = await captureSnapshot(page, { scanId: 's', url: 'http://test/' });
    expect(snap.axeFindings).toBeUndefined();
  });
});
