// Scan a list of pages with an Ariada CLI build and write one JSON of findings per page.
// Usage: node scan-pages.mjs <cli-bin.js> <pages.json> <outdir>
//   pages.json: [{ "site": "danderyd.se", "url": "https://www.danderyd.se/" }, ...]
// Env: ARIADA_BROWSER_PATH (headless chromium wrapper). Headless only, sequential, polite delay.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';

const run = promisify(execFile);
const [bin, pagesFile, outDir] = process.argv.slice(2);
if (!bin || !pagesFile || !outDir) {
  console.error('usage: scan-pages.mjs <cli-bin.js> <pages.json> <outdir>');
  process.exit(2);
}
const pages = JSON.parse(fs.readFileSync(pagesFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (u) => u.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 90);

for (const p of pages) {
  const work = path.join(outDir, 'raw-' + slug(p.url));
  fs.rmSync(work, { recursive: true, force: true });
  try {
    // The CLI exits non-zero when it finds violations; the report is what matters.
    await run(process.execPath, [bin, 'scan', p.url, '--domains', 'accessibility', '--format', 'json', '--output-dir', work, '--timeout-ms', '60000'], { timeout: 180000 }).catch(() => undefined);
    const rep = JSON.parse(fs.readFileSync(path.join(work, 'multi-domain-report.json'), 'utf8'));
    const findings = Object.values(rep.grid).flatMap((g) => g.accessibility || []);
    fs.writeFileSync(path.join(outDir, slug(p.url) + '.json'), JSON.stringify({ ...p, findings }, null, 1));
    console.log('ok', p.url, findings.length);
  } catch (e) {
    console.log('FAIL', p.url, String(e.message).slice(0, 120));
  }
  fs.rmSync(work, { recursive: true, force: true });
  await sleep(3000);
}
