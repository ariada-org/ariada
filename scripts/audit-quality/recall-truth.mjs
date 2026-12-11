// Ground truth for the recall gaps other tools report: measure the DOM directly.
// Usage: node recall-truth.mjs <pages.json> <out.json>
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../packages/core-playwright/package.json', import.meta.url));
const { chromium } = require('playwright');
const [pagesFile, out] = process.argv.slice(2);
const pages = JSON.parse(fs.readFileSync(pagesFile, 'utf8'));
const b = await chromium.launch({ executablePath: process.env.ARIADA_BROWSER_EXEC });
const ctx = await b.newContext({ userAgent: 'AccessibilityResearchBot (+https://ariada.ai)', locale: 'sv-SE', viewport: { width: 1280, height: 900 } });
const res = [];
for (const p of pages) {
  const page = await ctx.newPage();
  await page.goto(p.url, { waitUntil: 'load', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const txt = (e) => (e.textContent || '').trim();
    // duplicate ids
    const ids = new Map();
    for (const e of document.querySelectorAll('[id]')) ids.set(e.id, (ids.get(e.id) || []).concat(e));
    const dup = [...ids].filter(([id, es]) => id && es.length > 1).map(([id, es]) => ({ id, n: es.length, tags: es.map((e) => e.tagName.toLowerCase()).join(','), referenced: !!document.querySelector(`[for="${CSS.escape(id)}"],[aria-labelledby~="${CSS.escape(id)}"],[aria-describedby~="${CSS.escape(id)}"],[aria-controls~="${CSS.escape(id)}"],a[href="#${CSS.escape(id)}"]`) }));
    // form controls without an accessible name
    const named = (e) => {
      if ((e.getAttribute('aria-label') || '').trim()) return 'aria-label';
      const lb = e.getAttribute('aria-labelledby');
      if (lb && lb.split(/\s+/).some((i) => document.getElementById(i) && txt(document.getElementById(i)))) return 'aria-labelledby';
      if (e.id && [...document.querySelectorAll('label')].some((l) => l.htmlFor === e.id && txt(l))) return 'label-for';
      if (e.closest('label') && txt(e.closest('label'))) return 'label-wrap';
      if ((e.getAttribute('title') || '').trim()) return 'title';
      return null;
    };
    const controls = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]), select, textarea')].filter(vis);
    const unnamed = controls.filter((e) => !named(e)).map((e) => ({ html: e.outerHTML.slice(0, 160), placeholder: e.getAttribute('placeholder') }));
    const iframes = [...document.querySelectorAll('iframe')].map((e) => ({ vis: vis(e), title: !!(e.title || e.getAttribute('aria-label')), hidden: e.getAttribute('aria-hidden') === 'true' || e.getAttribute('role') === 'presentation', src: (e.src || '').slice(0, 80) }));
    const svgs = [...document.querySelectorAll('svg')].filter(vis).map((e) => ({ named: !!(e.getAttribute('aria-label') || e.querySelector('title') || e.getAttribute('aria-labelledby')), hiddenAT: e.getAttribute('aria-hidden') === 'true' || !!e.closest('[aria-hidden="true"]') || e.getAttribute('role') === 'presentation' || e.getAttribute('role') === 'none', roleImg: e.getAttribute('role') === 'img' }));
    const forms = [...document.querySelectorAll('form')].filter(vis).map((f) => ({ submit: !!f.querySelector('button:not([type=button]):not([type=reset]), input[type=submit], input[type=image]'), role: f.getAttribute('role'), inputs: f.querySelectorAll('input:not([type=hidden]),select,textarea').length }));
    const emptyLinks = [...document.querySelectorAll('a[href]')].filter(vis).filter((a) => !txt(a) && !a.getAttribute('aria-label') && !a.getAttribute('aria-labelledby') && !a.title && !a.querySelector('img[alt]:not([alt=""]),svg title,[aria-label]')).map((a) => a.outerHTML.slice(0, 140));
    return { dup, unnamed, iframes, svgs, forms, emptyLinks, totalIds: ids.size };
  });
  res.push({ url: p.url, ...r });
  await page.close();
}
await b.close();
fs.writeFileSync(out, JSON.stringify(res, null, 1));
const sum = (f) => res.reduce((a, r) => a + f(r), 0);
console.log('pages', res.length);
console.log('duplicate ids (distinct):', sum((r) => r.dup.length), 'pages with dup:', res.filter((r) => r.dup.length).length, 'of which referenced by label/aria/anchor:', sum((r) => r.dup.filter((d) => d.referenced).length));
console.log('visible controls without name:', sum((r) => r.unnamed.length), ' (with placeholder only:', sum((r) => r.unnamed.filter((u) => u.placeholder).length) + ')');
console.log('iframes: visible without title', sum((r) => r.iframes.filter((i) => i.vis && !i.title).length), ' hidden without title', sum((r) => r.iframes.filter((i) => !i.vis && !i.title).length));
console.log('visible svg without name and not hidden from AT:', sum((r) => r.svgs.filter((s) => !s.named && !s.hiddenAT).length), 'role=img unnamed:', sum((r) => r.svgs.filter((s) => s.roleImg && !s.named).length));
console.log('visible forms without submit button:', sum((r) => r.forms.filter((f) => !f.submit && f.inputs > 0).length), 'of', sum((r) => r.forms.length));
console.log('visible empty links:', sum((r) => r.emptyLinks.length));
