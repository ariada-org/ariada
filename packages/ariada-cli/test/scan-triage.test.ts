// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// --triage wiring (issue #1001): provider built from flags + host env
// key, pass applied to the finished report, needs-review findings
// kept out of counts and the exit gate, unevaluated listed with the
// reason. No network: jev without a key short-circuits to no-key.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import type { DomainModule, MultiDomainReport, UnifiedSnapshot } from '@ariada-org/core-engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';


import { EXIT_INVALID_ARGS, EXIT_OK } from '../src/exit-codes.js';
import { run } from '../src/parser.js';
import { runMultiDomainScan } from '../src/subcommands/scan-multi-domain.js';
import { runScan } from '../src/subcommands/scan.js';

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

const URL_UNDER_TEST = 'https://example.test/';

function stubSnapshot(url: string): UnifiedSnapshot {
  return {
    scanId: 'scan-1',
    url,
    timestamp: 0,
    axTree: [],
    domOutline: [
      {
        backendNodeId: 1,
        nodeName: 'IMG',
        selector: 'img.hero',
        attributes: { alt: 'IMG_1.jpg', src: '/IMG_1.jpg' },
      },
    ],
    perfMetrics: {},
    networkResources: [],
    timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
  } as unknown as UnifiedSnapshot;
}

describe('scan --help advertises triage flags', () => {
  it('shows --triage, --triage-base-url and --triage-model', async () => {
    const { stdout, stderr, out } = buffers();
    const code = await run(['scan', '--help'], { stdout, stderr });
    expect(code).toBe(EXIT_OK);
    expect(out()).toContain('--triage <provider>');
    expect(out()).toContain('--triage-base-url <url>');
    expect(out()).toContain('--triage-model <name>');
  });
});

describe('runScan with --triage jev and no key', () => {
  let savedKey: string | undefined;
  beforeEach(() => {
    savedKey = process.env.ARIADA_TRIAGE_API_KEY;
    delete process.env.ARIADA_TRIAGE_API_KEY;
  });
  afterEach(() => {
    if (savedKey === undefined) {
      delete process.env.ARIADA_TRIAGE_API_KEY;
    } else {
      process.env.ARIADA_TRIAGE_API_KEY = savedKey;
    }
  });

  it('lists the element unevaluated (no-key), keeps exit OK, writes the section to JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ariada-scan-triage-'));
    try {
      const { stdout, stderr, out } = buffers();
      const code = await runScan(
        URL_UNDER_TEST,
        { format: 'both', outputDir: dir, triage: 'jev' },
        stdout,
        stderr,
        async () => ({
          report: {
            scanId: 'scan-1',
            findings: { accessibility: [] },
            snapshot: stubSnapshot(URL_UNDER_TEST),
          } as never,
        }),
      );
      expect(code).toBe(EXIT_OK);
      expect(out()).toContain('0 violations');
      expect(out()).toContain('Triage (jev -> api.typesafe.ai, 0 bytes sent, 0 evaluated, 0 scored, 1 unevaluated)');
      expect(out()).toContain('no-key');
      const envelope = JSON.parse(await readFile(join(dir, 'scan.json'), 'utf8')) as {
        summary: { total: number };
        report: { triage?: { unevaluated: Array<{ reason: string }> } };
      };
      expect(envelope.summary.total).toBe(0);
      expect(envelope.report.triage?.unevaluated).toHaveLength(1);
      expect(envelope.report.triage?.unevaluated[0]?.reason).toBe('no-key');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('generic without a model is an argument error before any scan', async () => {
    const { stdout, stderr, err } = buffers();
    const code = await runScan(
      URL_UNDER_TEST,
      { triage: 'generic' },
      stdout,
      stderr,
      async () => ({ report: {} }),
    );
    expect(code).toBe(EXIT_INVALID_ARGS);
    expect(err()).toContain('--triage-model');
  });
});

describe('runMultiDomainScan with --triage jev and no key', () => {
  let savedKey: string | undefined;
  beforeEach(() => {
    savedKey = process.env.ARIADA_TRIAGE_API_KEY;
    delete process.env.ARIADA_TRIAGE_API_KEY;
  });
  afterEach(() => {
    if (savedKey === undefined) {
      delete process.env.ARIADA_TRIAGE_API_KEY;
    } else {
      process.env.ARIADA_TRIAGE_API_KEY = savedKey;
    }
  });

  it('per-site triage section lands in the JSON report, exit stays OK', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ariada-multi-triage-'));
    try {
      const { stdout, stderr, out } = buffers();
      const report: MultiDomainReport = {
        sites: [URL_UNDER_TEST],
        domains: ['accessibility'],
        grid: { [URL_UNDER_TEST]: { accessibility: [] } },
        interactions: [],
        crossSite: { systemic: [], divergence: [] },
      };
      const code = await runMultiDomainScan(
        [URL_UNDER_TEST],
        { format: 'both', outputDir: dir, triage: 'jev' },
        stdout,
        stderr,
        {
          capture: async (url) => stubSnapshot(url),
          discover: async () => [{ id: 'accessibility' }] as unknown as DomainModule[],
          scan: async () => report,
        },
      );
      expect(code).toBe(EXIT_OK);
      expect(out()).toContain('bytes sent, 0 evaluated, 0 scored, 1 unevaluated');
      const written = JSON.parse(
        await readFile(join(dir, 'multi-domain-report.json'), 'utf8'),
      ) as MultiDomainReport;
      expect(written.triage?.[URL_UNDER_TEST]?.unevaluated[0]?.reason).toBe('no-key');
      expect(written.grid[URL_UNDER_TEST]?.['accessibility']).toHaveLength(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
