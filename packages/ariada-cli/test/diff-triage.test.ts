// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// `ariada diff triage` (issue #1003): new or changed image/link texts
// in head versus base are judged; unchanged texts are not re-judged.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import { createFixtureProvider } from '@ariada-org/semantic-triage';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runDiffTriage } from '../src/commands/diff/triage.js';
import { EXIT_INVALID_ARGS, EXIT_OK } from '../src/exit-codes.js';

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

interface OutlineSpec {
  selector: string;
  nodeName: string;
  attributes: Record<string, string>;
}

function snapshotFileJson(elements: OutlineSpec[]): string {
  return JSON.stringify({
    snapshot: {
      scanId: 'scan-1',
      url: 'https://example.test/',
      timestamp: 0,
      axTree: [],
      domOutline: elements.map((element, index) => ({
        backendNodeId: index + 1,
        nodeName: element.nodeName,
        selector: element.selector,
        attributes: element.attributes,
      })),
      perfMetrics: {},
      networkResources: [],
      timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
    },
  });
}

const HEAD_ELEMENTS: OutlineSpec[] = [
  {
    selector: 'img.hero',
    nodeName: 'IMG',
    attributes: { alt: 'IMG_2031.jpg', src: '/IMG_2031.jpg' },
  },
  {
    selector: 'img.logo',
    nodeName: 'IMG',
    attributes: { alt: 'Company logo', src: '/logo.png' },
  },
  {
    selector: 'a.cta',
    nodeName: 'A',
    attributes: { href: '/buy', 'aria-label': 'Buy now' },
  },
  {
    selector: 'a.more',
    nodeName: 'A',
    attributes: { href: '/catalog', 'aria-label': 'click here' },
  },
];

const BASE_ELEMENTS: OutlineSpec[] = [
  {
    selector: 'img.hero',
    nodeName: 'IMG',
    attributes: { alt: 'Team photo at launch', src: '/IMG_2031.jpg' },
  },
  HEAD_ELEMENTS[1] as OutlineSpec,
  HEAD_ELEMENTS[2] as OutlineSpec,
];

describe('runDiffTriage', () => {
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

  it('judges new and changed texts from snapshot artifacts, skips unchanged', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ariada-diff-triage-'));
    try {
      const headPath = join(dir, 'head.json');
      const basePath = join(dir, 'base.json');
      const outPath = join(dir, 'triage.json');
      await writeFile(headPath, snapshotFileJson(HEAD_ELEMENTS), 'utf8');
      await writeFile(basePath, snapshotFileJson(BASE_ELEMENTS), 'utf8');
      const { stdout, stderr, out } = buffers();
      const provider = createFixtureProvider({ answers: { q: { type: 'noul', noul: 0.1 } } });
      const code = await runDiffTriage(
        { head: headPath, base: basePath, triage: 'jev', out: outPath },
        stdout,
        stderr,
        provider,
      );
      expect(code).toBe(EXIT_OK);
      expect(out()).toContain('2 evaluated, 2 not meaningful, 0 unevaluated');
      const report = JSON.parse(await readFile(outPath, 'utf8')) as {
        evaluated: number;
        judgedNotMeaningful: Array<{ selector: string; kind: string; probability: number }>;
        unevaluated: unknown[];
      };
      expect(report.evaluated).toBe(2);
      expect(
        report.judgedNotMeaningful.map((entry) => entry.selector).sort((a, b) => a.localeCompare(b)),
      ).toEqual([
        'a.more',
        'img.hero',
      ]);
      expect(report.judgedNotMeaningful[0]?.probability).toBe(0.1);
      expect(report.unevaluated).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('reads candidates from a ScanEvent stream with elementKind/text', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ariada-diff-triage-'));
    try {
      const headPath = join(dir, 'head-events.json');
      const basePath = join(dir, 'base-events.json');
      const event = (selector: string, elementKind: string, text: string) => ({
        kind: 'element_scan',
        scan_id: 'scan-1',
        seq: 1,
        selector,
        bbox: { x: 0, y: 0, w: 10, h: 10 },
        status: 'passed',
        elementKind,
        text,
      });
      await writeFile(
        headPath,
        JSON.stringify([
          event('img.hero', 'image', 'IMG_2031.jpg'),
          { ...event('img.hero', 'image', 'IMG_2031.jpg'), status: 'scanning' },
        ]),
        'utf8',
      );
      await writeFile(basePath, JSON.stringify([event('img.logo', 'image', 'Company logo')]), 'utf8');
      const { stdout, stderr, out } = buffers();
      const provider = createFixtureProvider({ answers: { q: { type: 'noul', noul: 0.05 } } });
      const code = await runDiffTriage(
        { head: headPath, base: basePath, triage: 'jev' },
        stdout,
        stderr,
        provider,
      );
      expect(code).toBe(EXIT_OK);
      expect(out()).toContain('1 evaluated, 1 not meaningful, 0 unevaluated');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('jev without a host key: every new element unevaluated no-key, exit OK', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ariada-diff-triage-'));
    try {
      const headPath = join(dir, 'head.json');
      const basePath = join(dir, 'base.json');
      const outPath = join(dir, 'triage.json');
      await writeFile(headPath, snapshotFileJson(HEAD_ELEMENTS), 'utf8');
      await writeFile(basePath, snapshotFileJson(BASE_ELEMENTS), 'utf8');
      const { stdout, stderr } = buffers();
      const code = await runDiffTriage(
        { head: headPath, base: basePath, triage: 'jev', out: outPath },
        stdout,
        stderr,
      );
      expect(code).toBe(EXIT_OK);
      const report = JSON.parse(await readFile(outPath, 'utf8')) as {
        evaluated: number;
        judgedNotMeaningful: unknown[];
        unevaluated: Array<{ reason: string }>;
      };
      expect(report.evaluated).toBe(0);
      expect(report.judgedNotMeaningful).toEqual([]);
      expect(report.unevaluated).toHaveLength(2);
      expect(report.unevaluated.every((entry) => entry.reason === 'no-key')).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('invalid provider and generic-without-model are argument errors', async () => {
    const first = buffers();
    expect(
      await runDiffTriage({ head: 'h', base: 'b', triage: 'bogus' as never }, first.stdout, first.stderr),
    ).toBe(EXIT_INVALID_ARGS);
    const second = buffers();
    expect(
      await runDiffTriage({ head: 'h', base: 'b', triage: 'generic' }, second.stdout, second.stderr),
    ).toBe(EXIT_INVALID_ARGS);
    expect(second.err()).toContain('--model');
  });
});
