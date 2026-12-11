// For every serious/critical (non needs-review) rule in a scan directory, sample up to N nodes and
// collect ground-truth evidence from the live DOM (headless Playwright): outer HTML, visibility,
// accessible-name inputs, computed colours, and for contrast rules a pixel measurement of the
// rendered element (most frequent pixel colour vs computed text colour).
// Usage: node sample-nodes.mjs <scan-dir> <out.json> [perRule=5] [severities=serious,critical]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../packages/core-playwright/package.json', import.meta.url));
const { chromium } = require('playwright');
const [dir, out, per = '5', sev = 'serious,critical'] = process.argv.slice(2);
const sevs = new Set(sev.split(','));
const UA = 'AccessibilityResearchBot (+https://ariada.ai)';
const rows = [];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const x of r.findings) if (!x.needsReview && sevs.has(x.severity)) rows.push({ site: r.site, url: r.url, f: x });
}
const byRule = new Map();
for (const r of rows) (byRule.get(r.f.ruleId) ?? byRule.set(r.f.ruleId, []).get(r.f.ruleId)).push(r);
const picked = [];
for (const [rule, list] of byRule) {
  // round-robin across sites so one site cannot supply all five
  const bySite = new Map();
  for (const r of list) (bySite.get(r.site) ?? bySite.set(r.site, []).get(r.site)).push(r);
  const queues = [...bySite.values()];
  const take = [];
  while (take.length < Number(per) && queues.some((q) => q.length)) for (const q of queues) if (q.length && take.length < Number(per)) take.push(q.shift());
  picked.push({ rule, total: list.length, sites: bySite.size, take });
}
const b = await chromium.launch({ executablePath: process.env.ARIADA_BROWSER_EXEC });
const ctx = await b.newContext({ userAgent: UA, locale: 'sv-SE', viewport: { width: 1280, height: 900 } });
const shot = await ctx.newPage();
const pageCache = new Map();
async function pageFor(url) {
  if (pageCache.has(url)) return pageCache.get(url);
  for (const [, p] of pageCache) await p.close();
  pageCache.clear();
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'load', timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(1500);
  pageCache.set(url, p);
  return p;
}
async function pixels(png) {
  return shot.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const cnt = new Map();
    for (let i = 0; i < d.length; i += 4) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; cnt.set(k, (cnt.get(k) || 0) + 1); }
    const top = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => ({ rgb: [k >> 16, (k >> 8) & 255, k & 255], share: n / (d.length / 4) }));
    return { top, distinct: cnt.size };
  }, png.toString('base64'));
}
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b2) => { const x = lum(a), y = lum(b2); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const result = [];
for (const g of picked) {
  const entry = { rule: g.rule, total: g.total, sites: g.sites, nodes: [] };
  for (const { site, url, f } of g.take) {
    const n = { site, url, selector: f.element.selector, role: f.element.role, name: f.element.name, message: f.message };
    try {
      const p = await pageFor(url);
      const info = await p.evaluate(({ selector, role, name }) => {
        let el = null;
        if (selector) { try { el = document.querySelector(selector); } catch {} }
        if (!el && name) {
          const want = name.trim().slice(0, 60);
          const all = [...document.querySelectorAll(role && /^[a-z0-9]+$/.test(role) ? role : '*')];
          el = all.find((e) => (e.textContent || '').trim().startsWith(want) && e.children.length < 6) || null;
        }
        if (!el) return { found: false };
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        el.scrollIntoView({ block: 'center' });
        const r2 = el.getBoundingClientRect();
        return {
          found: true, tag: el.tagName.toLowerCase(), html: el.outerHTML.slice(0, 500),
          parentHtml: (el.parentElement?.outerHTML || '').slice(0, 400),
          text: (el.textContent || '').trim().slice(0, 120), visible: r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none',
          rect: { x: r2.x, y: r2.y, w: r2.width, h: r2.height }, color: cs.color, bg: cs.backgroundColor, bgImage: cs.backgroundImage.slice(0, 80), fontSize: cs.fontSize, fontWeight: cs.fontWeight,
          lang: el.closest('[lang]')?.getAttribute('lang') || null, htmlLang: document.documentElement.getAttribute('lang'),
          inAriaHidden: !!el.closest('[aria-hidden="true"]'), disabled: el.matches(':disabled,[aria-disabled="true"]'),
        };
      }, { selector: n.selector, role: n.role, name: n.name });
      Object.assign(n, info);
      if (info.found && info.visible && /contrast/.test(g.rule)) {
        const clip = { x: Math.max(0, info.rect.x), y: Math.max(0, info.rect.y), width: Math.min(info.rect.w, 600), height: Math.min(info.rect.h, 200) };
        if (clip.width > 1 && clip.height > 1) {
          const png = await p.screenshot({ clip });
          n.pixels = await pixels(png);
          const m = info.color.match(/\d+(\.\d+)?/g)?.map(Number) || [0, 0, 0];
          const text = m.slice(0, 3);
          const dom = n.pixels.top.filter((t) => ratio(t.rgb, text) > 1.01);
          n.measuredRatio = n.pixels.top.length ? Math.min(...n.pixels.top.slice(0, 1).map((t) => ratio(t.rgb, text))) : null;
          n.measuredNote = 'ratio of computed text colour vs the most frequent rendered pixel colour in the element box';
        }
      }
    } catch (e) { n.error = String(e.message).slice(0, 120); }
    entry.nodes.push(n);
  }
  result.push(entry);
}
await b.close();
fs.writeFileSync(out, JSON.stringify(result, null, 1));
console.log(result.map((r) => `${r.rule}: ${r.total} nodes, ${r.sites} sites, sampled ${r.nodes.length}`).join('\n'));
