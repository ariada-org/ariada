// Run free local accessibility checkers on the same pages and normalise their output.
// Usage (from a dir with axe-core, @axe-core/playwright, playwright-core, pa11y, lighthouse,
// accessibility-checker, chrome-launcher installed):
//   CHROME=<chrome-headless-shell> node competitors.mjs <pages.json> <outdir> [tools=axe,pa11y,lighthouse,ibm]
// Headless only. One normalised JSON per tool and page: [{tool,url,ruleId,wcag,impact,selector,html,message}].
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(path.join(process.cwd(), 'package.json'));
const CHROME = process.env.CHROME;
process.env.PUPPETEER_EXECUTABLE_PATH = CHROME;
const [pagesFile, outDir, toolsArg] = process.argv.slice(2);
const tools = (toolsArg || 'axe,pa11y,lighthouse,ibm').split(',');
const pages = JSON.parse(fs.readFileSync(pagesFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const UA = 'AccessibilityResearchBot (+https://ariada.ai)';
const slug = (u) => u.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 90);
const wcagFromTags = (tags) => tags.filter((t) => /^wcag\d{3,}$/.test(t)).map((t) => t.slice(4)[0] + '.' + t.slice(4)[1] + '.' + t.slice(4).slice(2));

async function axe(url) {
  const { chromium } = require('playwright-core');
  const { AxeBuilder } = require('@axe-core/playwright');
  const b = await chromium.launch({ executablePath: CHROME });
  const ctx = await b.newContext({ userAgent: UA, locale: 'sv-SE', viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(url, { waitUntil: 'load', timeout: 60000 });
  await p.waitForTimeout(1500);
  const r = await new AxeBuilder({ page: p }).analyze();
  await b.close();
  const rows = [];
  for (const v of r.violations) for (const n of v.nodes) rows.push({ ruleId: v.id, wcag: wcagFromTags(v.tags), impact: v.impact, selector: n.target.join(' '), html: n.html.slice(0, 300), message: v.help });
  return { rows, incomplete: r.incomplete.reduce((a, v) => a + v.nodes.length, 0), version: r.testEngine.version };
}
async function pa11y(url) {
  const pa = require('pa11y');
  const r = await pa(url, { runners: ['htmlcs'], standard: 'WCAG2AA', userAgent: UA, timeout: 60000, chromeLaunchConfig: { executablePath: CHROME, args: ['--no-sandbox'] }, ignore: ['notice'] });
  return { rows: r.issues.map((i) => ({ ruleId: i.code, wcag: (i.code.match(/Principle\d\.Guideline(\d)_(\d)\.\d_\d_(\d)/) || []).slice(1).join('.') , impact: i.type, selector: i.selector, html: (i.context || '').slice(0, 300), message: i.message })) };
}
async function lighthouse(url) {
  const lh = (await import(require.resolve('lighthouse'))).default;
  const { launch } = await import(require.resolve('chrome-launcher'));
  const chrome = await launch({ chromePath: CHROME, chromeFlags: ['--headless', '--no-sandbox'] });
  try {
    const r = await lh(url, { port: chrome.port, onlyCategories: ['accessibility'], output: 'json', logLevel: 'error', locale: 'sv', emulatedUserAgent: UA });
    const rows = [];
    for (const a of Object.values(r.lhr.audits)) {
      if (a.score === null || a.score === 1 || !a.details?.items) continue;
      for (const it of a.details.items) rows.push({ ruleId: a.id, wcag: [], impact: 'lighthouse', selector: it.node?.selector || '', html: (it.node?.snippet || '').slice(0, 300), message: a.title });
    }
    return { rows, score: r.lhr.categories.accessibility.score, version: r.lhr.lighthouseVersion };
  } finally { await chrome.kill(); }
}
async function ibm(url) {
  const ac = require('accessibility-checker');
  const r = await ac.getCompliance(url, slug(url));
  const rep = r.report;
  const rows = (rep.results || []).filter((x) => x.value[1] !== 'PASS' && x.value[0] !== 'INFORMATION' ).map((x) => ({ ruleId: x.ruleId, wcag: [], impact: x.value.join('/'), selector: x.path?.dom || '', html: (x.snippet || '').slice(0, 300), message: x.message }));
  await ac.close?.();
  return { rows };
}
const impl = { axe, pa11y, lighthouse, ibm };
for (const t of tools) {
  for (const p of pages) {
    const f = path.join(outDir, `${t}__${slug(p.url)}.json`);
    let fd;
    try {
      fd = fs.openSync(f, 'wx'); // claim the output file; skip pages already done
    } catch {
      continue;
    }
    try {
      const r = await impl[t](p.url);
      fs.writeSync(fd, JSON.stringify({ tool: t, ...p, ...r }, null, 1));
      fs.closeSync(fd);
      fd = undefined;
      console.log('ok', t, p.url, r.rows.length);
    } catch (e) {
      console.log('FAIL', t, p.url, String(e.message).slice(0, 150));
      if (fd !== undefined) {
        fs.closeSync(fd);
        fs.unlinkSync(f); // let a later run retry this page
      }
    }
  }
}
process.exit(0);
