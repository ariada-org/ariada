// Resolve home + N inner pages per site (same-origin links from the main navigation).
// Usage: node pick-pages.mjs <out.json> <inner=2> <host>...
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(new URL('../../packages/core-playwright/package.json', import.meta.url));
const { chromium } = require('playwright');
const [out, inner, ...hosts] = process.argv.slice(2);
const UA = 'AccessibilityResearchBot (+https://ariada.ai)';
const b = await chromium.launch({ executablePath: process.env.ARIADA_BROWSER_EXEC });
const pages = [];
for (const host of hosts) {
  const ctx = await b.newContext({ userAgent: UA, locale: 'sv-SE' });
  const p = await ctx.newPage();
  const home = 'https://www.' + host + '/';
  await p.goto(home, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  const final = p.url();
  const origin = new URL(final).origin;
  pages.push({ site: host, url: final });
  const links = await p.$$eval('nav a[href], header a[href]', (as) => as.map((a) => a.href));
  const seen = new Set([final]);
  for (const l of links) {
    try {
      const u = new URL(l);
      if (u.origin !== origin || u.hash && u.pathname === '/' || /\.(pdf|docx?|xlsx?|jpg|png)$/i.test(u.pathname)) continue;
      u.hash = '';
      if (u.pathname.split('/').filter(Boolean).length < 1) continue;
      if (seen.has(u.href)) continue;
      seen.add(u.href);
      pages.push({ site: host, url: u.href });
      if (pages.filter((x) => x.site === host).length > Number(inner)) break;
    } catch {}
  }
  await ctx.close();
}
await b.close();
fs.writeFileSync(out, JSON.stringify(pages, null, 1));
console.log(pages.map((x) => x.url).join('\n'));
