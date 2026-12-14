// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// The public demo page (apps/ariada-org/src/pages/demo.astro) renders a
// MultiDomainReport fixture committed at apps/ariada-org/public/demo/. This
// test proves the committed fixture is the real, reproducible output of a
// local, offline scan over the project's own fixture pages -- not a
// hand-authored sample -- by running the same scan again and comparing.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import type { MultiDomainReport } from '@ariada-org/core-engine';
import {
  discoverDomains,
  runMultiDomainScan as runCoreMultiDomainScan,
} from '@ariada-org/core-engine';
import { describe, it, expect } from 'vitest';

import { EXIT_OK } from '../src/exit-codes.js';
import type { WithProvenance } from '../src/origin.js';
import { ownVersion } from '../src/own-version.js';
import {
  runMultiDomainScan,
  type AttributedMultiDomainReport,
} from '../src/subcommands/scan-multi-domain.js';

function devNull(): Writable {
  return new Writable({
    write(_chunk, _enc, cb) {
      cb();
    },
  });
}

const DEMO_DOMAINS = ['accessibility', 'sustainability', 'privacy'];

const DEMO_FIXTURE_URL = new URL(
  '../../../apps/ariada-org/public/demo/multi-domain-report.json',
  import.meta.url,
);

/**
 * Drops the fields that legitimately differ between two runs: the moments
 * the scan was taken (`producedBy.scannedAt`, top-level `generatedAt`).
 * Everything else in the report -- including which tool and which rule-pack
 * versions produced it (`toolVersion` included) -- stays in the comparison,
 * because a change there IS a change in what the report asserts.
 *
 * Comparing the moment would demand that two runs happen in the same
 * millisecond. It is checked separately instead, as a real instant.
 */
function withoutTheMoment(report: unknown): unknown {
  const seen = report as {
    producedBy?: Record<string, unknown>;
    generatedAt?: unknown;
    toolVersion?: unknown;
  };
  // `generatedAt` is a moment, so it differs between any two runs; it is
  // dropped here and checked on its own terms in the test body. `toolVersion`
  // is a fact about the producing tool, not a moment: it stays in the
  // comparison, so a fixture stamped by another version fails loudly.
  if (seen.generatedAt !== undefined) {
    expect(String(seen.generatedAt)).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  }
  expect(typeof seen.toolVersion).toBe('string');
  const { generatedAt: _generatedAt, ...top } = seen;
  if (seen.producedBy === undefined) return top;
  const { scannedAt, ...rest } = seen.producedBy;
  expect(String(scannedAt)).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  return { ...top, producedBy: rest };
}

describe('website demo fixture — real, reproducible scan', () => {
  it('is byte-identical to a fresh offline scan over the committed local fixtures', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ariada-demo-fixture-check-'));
    try {
      const fixtures = [
        new URL('../../ariada-test-fixtures/fixtures/cross-site-failing.html', import.meta.url)
          .href,
        new URL('../../ariada-test-fixtures/fixtures/cross-site-passing.html', import.meta.url)
          .href,
      ];

      const code = await runMultiDomainScan(
        fixtures,
        {
          domains: DEMO_DOMAINS,
          format: 'json',
          outputDir: dir,
          severityThreshold: 'critical',
        },
        devNull(),
        devNull(),
        {
          discover: () => Promise.resolve(discoverDomains({})),
          scan: (input) => runCoreMultiDomainScan(input),
        },
      );
      expect(code).toBe(EXIT_OK);

      const fresh = JSON.parse(
        await readFile(join(dir, 'multi-domain-report.json'), 'utf8'),
      ) as WithProvenance<MultiDomainReport>;
      const committed = JSON.parse(
        await readFile(DEMO_FIXTURE_URL, 'utf8'),
      ) as WithProvenance<MultiDomainReport>;

      // The committed website fixture must be exactly what a fresh run
      // produces -- proof it is real and reproducible, not hand-authored.
      expect(withoutTheMoment(fresh)).toEqual(withoutTheMoment(committed));

      // A report is evidence under a signed accessibility statement, so it has
      // to say what produced it. Asserted here as well as in the comparison
      // above, because a fixture regenerated without it would make both sides
      // agree on saying nothing.
      expect(fresh.producedBy?.tool).toBe('@ariada-org/cli');
      expect(Object.keys(fresh.producedBy?.components ?? {})).toContain(
        '@ariada-org/wcag-rules-extended',
      );

      // Top-level attribution (issue #759): the report itself, not only the
      // JSON writer's nested provenance, says which tool produced it and when.
      const attributed = fresh as unknown as Partial<AttributedMultiDomainReport>;
      expect(attributed.toolVersion).toBe(ownVersion());
      expect(String(attributed.generatedAt)).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
      expect(new Date(Date.parse(String(attributed.generatedAt))).toISOString()).toBe(
        attributed.generatedAt,
      );

      // Phase C definition-of-done shape, asserted explicitly so a future
      // fixture change that breaks the demo story fails loudly here.
      expect(fresh.sites).toHaveLength(2);
      expect(fresh.domains).toEqual(['accessibility', 'privacy', 'sustainability']);
      for (const site of fresh.sites) {
        for (const domain of fresh.domains) {
          expect(Array.isArray(fresh.grid[site]?.[domain])).toBe(true);
        }
      }
      expect(fresh.crossSite.divergence.length).toBeGreaterThanOrEqual(1);
      expect(fresh.interactions.length).toBeGreaterThanOrEqual(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('runs a second offline scan producing the identical report (determinism)', async () => {
    const dirA = await mkdtemp(join(tmpdir(), 'ariada-demo-fixture-det-a-'));
    const dirB = await mkdtemp(join(tmpdir(), 'ariada-demo-fixture-det-b-'));
    try {
      const fixtures = [
        new URL('../../ariada-test-fixtures/fixtures/cross-site-failing.html', import.meta.url)
          .href,
        new URL('../../ariada-test-fixtures/fixtures/cross-site-passing.html', import.meta.url)
          .href,
      ];
      const runOnce = async (outputDir: string): Promise<unknown> => {
        await runMultiDomainScan(
          fixtures,
          {
            domains: DEMO_DOMAINS,
            format: 'json',
            outputDir,
            severityThreshold: 'critical',
          },
          devNull(),
          devNull(),
          {
            discover: () => Promise.resolve(discoverDomains({})),
            scan: (input) => runCoreMultiDomainScan(input),
          },
        );
        return JSON.parse(await readFile(join(outputDir, 'multi-domain-report.json'), 'utf8'));
      };
      const [a, b] = await Promise.all([runOnce(dirA), runOnce(dirB)]);
      expect(withoutTheMoment(a)).toEqual(withoutTheMoment(b));
    } finally {
      await rm(dirA, { recursive: true, force: true });
      await rm(dirB, { recursive: true, force: true });
    }
  });
});
