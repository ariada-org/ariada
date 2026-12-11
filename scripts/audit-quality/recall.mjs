// Compare per-page rule coverage of an Ariada scan dir against competitor outputs.
// Usage: node recall.mjs <ariada-scan-dir> <competitor-dir>
import fs from 'node:fs';
import path from 'node:path';
const [ar, comp] = process.argv.slice(2);
const slug = (u) => u.replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/gi, '_').slice(0, 90);
const A = new Map();
for (const f of fs.readdirSync(ar).filter((x) => x.endsWith('.json'))) {
  const r = JSON.parse(fs.readFileSync(path.join(ar, f), 'utf8'));
  A.set(slug(r.url), new Map());
  for (const x of r.findings) { const m = A.get(slug(r.url)); m.set(x.ruleId, (m.get(x.ruleId) || 0) + 1); }
}
const out = {};
for (const f of fs.readdirSync(comp)) {
  const r = JSON.parse(fs.readFileSync(path.join(comp, f), 'utf8'));
  const a = A.get(slug(r.url)); if (!a) continue;
  const t = (out[r.tool] ||= {});
  const per = {};
  for (const x of r.rows) per[x.ruleId] = (per[x.ruleId] || 0) + 1;
  for (const [rule, n] of Object.entries(per)) {
    const e = (t[rule] ||= { nodes: 0, pages: 0, ariadaPages: 0 });
    e.nodes += n; e.pages++; if (a.has(rule)) e.ariadaPages++;
  }
}
for (const [tool, rules] of Object.entries(out)) {
  console.log('\n## ' + tool);
  for (const [rule, e] of Object.entries(rules).sort((x, y) => y[1].nodes - x[1].nodes)) console.log(`${String(e.nodes).padStart(5)} nodes ${String(e.pages).padStart(2)} pages  ariada-same-rule-on ${e.ariadaPages}/${e.pages}  ${rule}`);
}
