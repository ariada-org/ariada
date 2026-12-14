// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
/**
 * Regression guards for the conformance-evidence generator bugs B1–B5
 * (docs/prd/BUGS_EVIDENCE_EXPORT_2026-08-01.md):
 *
 *  B1  a criterion with findings in the scan (e.g. `video-caption` mapped as
 *      `122`) must not come out as "Supports" — the report contradicted its
 *      own scan. Invariant checked for ALL rules at once, not spot-checked.
 *  B2  evaluationDate comes from the scan data, never the Unix epoch.
 *  B3  productName defaults to the domain of the first scanned surface;
 *      `--product-name` overrides it.
 *  B4  productVersion (the checked product) and toolVersion (our commit)
 *      are two distinct fields.
 *  B5  a criterion with no automated findings is never "Supports" on the
 *      strength of that silence alone; it carries honest wording that
 *      manual verification is required.
 */
import { mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import type { MultiDomainReport } from '@ariada-org/core-engine';
import { canonicalCriterion, emitEn301549, emitVpat, type ReportMeta } from '@ariada-org/evidence-emitter';
import { describe, expect, it } from 'vitest';

import { runEvidenceExport, type EvidenceExportOptions } from '../src/subcommands/evidence.js';

const TOOL_SHA = 'deadbeefcafe1234';

function buffers(): {
  stdout: Writable;
  stderr: Writable;
  out: () => string;
  err: () => string;
} {
  const outChunks: Buffer[] = [];
  const errChunks: Buffer[] = [];
  return {
    stdout: new Writable({
      write(chunk: Buffer, _enc, cb) {
        outChunks.push(chunk);
        cb();
      },
    }),
    stderr: new Writable({
      write(chunk: Buffer, _enc, cb) {
        errChunks.push(chunk);
        cb();
      },
    }),
    out: () => Buffer.concat(outChunks).toString('utf8'),
    err: () => Buffer.concat(errChunks).toString('utf8'),
  };
}

type AnyFinding = Record<string, unknown>;

function finding(partial: AnyFinding): AnyFinding {
  return {
    id: `f-${String(partial['ruleId'])}`,
    scanId: 'scan-b1',
    domain: 'accessibility',
    severity: 'serious',
    element: { selector: 'video.hero' },
    message: 'finding',
    ...partial,
  };
}

/** Run the evidence export on a fixture report and return the emitted JSON. */
async function exportFixture(
  report: unknown,
  options: Omit<EvidenceExportOptions, 'out' | 'format'> & { format?: 'vpat' | 'en301549' },
  pinMtime?: Date,
): Promise<{ emitted: Record<string, any>; html: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'ariada-evidence-bugs-'));
  const input = join(dir, 'multi-domain-report.json');
  const out = join(dir, 'evidence.html');
  try {
    await writeFile(input, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    if (pinMtime) await utimes(input, pinMtime, pinMtime);
    const b = buffers();
    const code = await runEvidenceExport(
      input,
      { format: options.format ?? 'vpat', out, ...options },
      b.stdout,
      b.stderr,
      { getHeadSha: async () => TOOL_SHA },
    );
    if (code !== 0) throw new Error(`evidence export failed (${code}): ${b.err()}`);
    expect(code).toBe(0);
    const html = await readFile(out, 'utf8');
    const m = html.match(/<script type="application\/json" id="ariada-evidence-json">([\s\S]*?)<\/script>/);
    expect(m, 'emitted JSON script block present').not.toBeNull();
    const raw = m?.[1] ?? '';
    const json = raw
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'")
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&amp;', '&');
    return { emitted: JSON.parse(json) as Record<string, any>, html };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function reportWith(
  findings: AnyFinding[],
  sites: string[] = ['https://designsystemet.no/no/components'],
): unknown {
  const first = sites[0] ?? 'https://designsystemet.no/no/components';
  return {
    sites,
    domains: ['accessibility'],
    grid: { [first]: { accessibility: findings } },
    interactions: [],
    crossSite: { systemic: [], divergence: [] },
  } as unknown as MultiDomainReport;
}

const baseMeta: ReportMeta = {
  productName: 'Fixture',
  evaluator: 'Fixture',
  evaluationDate: '2026-05-15',
  scope: 'https://example.com',
};

describe('B1 — report must not contradict its own scan', () => {
  it('B1 fixture: two video-caption findings mapped as `122` → 1.2.2 Does Not Support', async () => {
    const { emitted } = await exportFixture(
      reportWith([
        finding({ ruleId: 'video-caption', severity: 'critical', wcagMapping: ['122'] }),
        finding({
          ruleId: 'video-caption',
          severity: 'critical',
          wcagMapping: ['122'],
          element: { selector: 'video.promo' },
        }),
      ]),
      {},
    );
    const row = emitted['criteria'].find((c: any) => c['criterion'] === '1.2.2');
    expect(row?.['conformance']).toBe('Does Not Support');
    expect(row?.['remarks']).toContain('video-caption');
    expect(emitted['summary']['supports']).toBe(0);
  });

  it('B1 invariant: NO criterion with findings in the scan gets "Supports" (all rules at once, mixed notations)', async () => {
    // One finding per notation the wild actually produces: run-together
    // digits, bare dotted, SC-prefixed, WCAG-prefixed, regulatory-mapped,
    // and the singular `criterion` field.
    const findings: AnyFinding[] = [
      finding({ ruleId: 'video-caption', severity: 'critical', wcagMapping: ['122'] }),
      finding({ ruleId: 'image-alt', severity: 'serious', wcagMapping: ['1.1.1'] }),
      finding({
        ruleId: 'color-contrast',
        severity: 'serious',
        regulatoryMapping: [{ framework: 'WCAG', code: 'SC 1.4.3' }],
      }),
      finding({ ruleId: 'focus-visible', severity: 'moderate', wcagMapping: ['WCAG 2.4.7'] }),
      finding({ ruleId: 'label-in-name', severity: 'minor', wcagMapping: ['2.5.3'] }),
      finding({ ruleId: 'name-role-value', severity: 'serious', criterion: '4.1.2' }),
      finding({ ruleId: 'focus-not-obscured', severity: 'serious', wcagMapping: ['2411'] }),
      finding({ ruleId: 'error-identification', severity: 'moderate', wcagMapping: ['3.3.1'] }),
    ];
    const expected: Record<string, string> = {
      '1.2.2': 'Does Not Support',
      '1.1.1': 'Does Not Support',
      '1.4.3': 'Does Not Support',
      '2.4.7': 'Partially Supports',
      '2.5.3': 'Partially Supports',
      '4.1.2': 'Does Not Support',
      '2.4.11': 'Does Not Support',
      '3.3.1': 'Partially Supports',
    };
    const { emitted } = await exportFixture(reportWith(findings), {});
    for (const [sc, conformance] of Object.entries(expected)) {
      const row = emitted['criteria'].find((c: any) => c['criterion'] === sc);
      expect(row, `criterion ${sc} present`).toBeDefined();
      expect(row?.['conformance'], `${sc} must not be Supports when the scan has findings`).not.toBe(
        'Supports',
      );
      expect(row?.['conformance'], `${sc} mapping must reach the verdict`).toBe(conformance);
      expect(row?.['remarks']?.length, `${sc} remarks cite the finding`).toBeGreaterThan(0);
    }
    expect(emitted['summary']['supports']).toBe(0);
  });

  it('B1 at the emitter boundary: raw codes (`122`, `SC 1.1.1`) normalise inside emitVpat / emitEn301549', () => {
    const violations = [
      {
        id: 'video-caption',
        description: 'd',
        help: 'h',
        impact: 'critical' as const,
        wcag: ['122', 'SC 1.1.1'],
      },
    ];
    const vpat = emitVpat(violations, baseMeta);
    expect(vpat.criteria.find((c) => c.criterion === '1.2.2')?.conformance).toBe('Does Not Support');
    expect(vpat.criteria.find((c) => c.criterion === '1.1.1')?.conformance).toBe('Does Not Support');

    const en = emitEn301549(violations, baseMeta);
    expect(en.clauses.find((c) => c.clause === '11.1.2.2')?.status).toBe('non-conformant');
    expect(en.clauses.find((c) => c.clause === '11.1.1.1')?.status).toBe('non-conformant');
  });

  it('B1 single source of truth: canonicalCriterion handles every notation', () => {
    expect(canonicalCriterion('122')).toBe('1.2.2');
    expect(canonicalCriterion('2411')).toBe('2.4.11');
    expect(canonicalCriterion('SC 1.1.1')).toBe('1.1.1');
    expect(canonicalCriterion('WCAG 2.4.7')).toBe('2.4.7');
    expect(canonicalCriterion(' 1.4.3 ')).toBe('1.4.3');
  });
});

describe('B2 — evaluationDate comes from the scan data', () => {
  it('uses the scan timestamp recorded in the report JSON, never the epoch', async () => {
    const report = {
      ...(reportWith([finding({ ruleId: 'image-alt', wcagMapping: ['1.1.1'] })]) as object),
      generatedAt: '2026-01-15T10:20:30.000Z',
    };
    const { emitted } = await exportFixture(report, {});
    expect(emitted['meta']['evaluationDate']).toBe('2026-01-15');
    expect(emitted['meta']['evaluationDate']).not.toBe('1970-01-01');
  });

  it('falls back to the report file timestamp when the JSON carries no date', async () => {
    const pinned = new Date('2025-03-04T05:06:07.000Z');
    const { emitted } = await exportFixture(
      reportWith([finding({ ruleId: 'image-alt', wcagMapping: ['1.1.1'] })]),
      {},
      pinned,
    );
    expect(emitted['meta']['evaluationDate']).toBe('2025-03-04');
    expect(emitted['meta']['evaluationDate']).not.toBe('1970-01-01');
  });
});

describe('B3 — productName', () => {
  it('defaults to the domain of the first scanned surface', async () => {
    const { emitted } = await exportFixture(
      reportWith([finding({ ruleId: 'image-alt', wcagMapping: ['1.1.1'] })]),
      {},
    );
    expect(emitted['meta']['productName']).toBe('designsystemet.no');
    expect(emitted['meta']['productName']).not.toBe('Ariada scanned property set');
  });

  it('honours an explicit product name', async () => {
    const { emitted } = await exportFixture(
      reportWith([finding({ ruleId: 'image-alt', wcagMapping: ['1.1.1'] })]),
      { productName: 'Digdir design system' },
    );
    expect(emitted['meta']['productName']).toBe('Digdir design system');
  });
});

describe('B4 — product version vs tool version are distinct fields', () => {
  it('productVersion defaults to "not specified"; toolVersion carries our commit', async () => {
    const { emitted } = await exportFixture(
      reportWith([finding({ ruleId: 'image-alt', wcagMapping: ['1.1.1'] })]),
      {},
    );
    expect(emitted['meta']['productVersion']).toBe('not specified');
    expect(emitted['meta']['toolVersion']).toBe(TOOL_SHA);
    expect(emitted['meta']['productVersion']).not.toBe(emitted['meta']['toolVersion']);
  });

  it('honours an explicit product version without touching toolVersion', async () => {
    const { emitted } = await exportFixture(
      reportWith([finding({ ruleId: 'image-alt', wcagMapping: ['1.1.1'] })]),
      { productVersion: '2.5.0' },
    );
    expect(emitted['meta']['productVersion']).toBe('2.5.0');
    expect(emitted['meta']['toolVersion']).toBe(TOOL_SHA);
  });
});

describe('B5 — silence is not support', () => {
  it('VPAT: a criterion with no findings is Not Evaluated with manual-verification wording, never Supports', async () => {
    const { emitted } = await exportFixture(
      reportWith([finding({ ruleId: 'image-alt', severity: 'serious', wcagMapping: ['1.1.1'] })]),
      {},
    );
    const untouched = emitted['criteria'].find((c: any) => c['criterion'] === '1.3.5');
    expect(untouched?.['conformance']).toBe('Not Evaluated');
    expect(untouched?.['conformance']).not.toBe('Supports');
    expect(untouched?.['remarks']).toContain('No automated violations detected');
    expect(untouched?.['remarks']).toContain('manual verification required');
    expect(emitted['summary']['supports']).toBe(0);
  });

  it('EN 301 549: a clause with no findings is not-evaluated, not conformant', () => {
    const en = emitEn301549([], baseMeta);
    const clause = en.clauses.find((c) => c.clause === '11.1.3.5');
    expect(clause?.status).toBe('not-evaluated');
    expect(clause?.status).not.toBe('conformant');
    expect(clause?.remarks).toContain('manual verification required');
    expect(en.summary.conformant).toBe(0);
  });

  it('EN 301 549 via the CLI: findings land, silence stays not-evaluated', async () => {
    const { emitted } = await exportFixture(
      reportWith([finding({ ruleId: 'video-caption', severity: 'critical', wcagMapping: ['122'] })]),
      { format: 'en301549' },
    );
    expect(emitted['clauses'].find((c: any) => c['clause'] === '11.1.2.2')?.['status']).toBe(
      'non-conformant',
    );
    expect(emitted['clauses'].find((c: any) => c['clause'] === '11.1.3.5')?.['status']).toBe(
      'not-evaluated',
    );
    expect(emitted['summary']['conformant']).toBe(0);
  });
});
