// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB, Sweden, org.nr 559452-5726)
// SPDX-License-Identifier: EUPL-1.2
//
// Integration guard for the Lane A follow-up hunk: --product-name and
// --product-version must reach runEvidenceExport through the parser.
// The options layer is covered by evidence-bugs-2026.test.ts; this test
// covers only the CLI wiring (commander camelCase + pass-through).
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { EXIT_OK } from '../src/exit-codes.js';
import { run } from '../src/parser.js';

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

const REPORT = {
  sites: ['https://designsystemet.no/no/components'],
  domains: ['accessibility'],
  grid: {
    'https://designsystemet.no/no/components': {
      accessibility: [
        {
          ruleId: 'image-alt',
          severity: 'serious',
          criterion: '1.1.1',
          wcagMapping: ['1.1.1'],
          message: 'Image has no alternative text',
        },
      ],
    },
  },
  interactions: [],
  crossSite: { systemic: [], divergence: [] },
};

describe('evidence command — product flags wiring', () => {
  it('shows --product-name and --product-version in evidence --help', async () => {
    const { stdout, stderr, out } = buffers();
    const code = await run(['evidence', '--help'], { stdout, stderr });
    expect(code).toBe(EXIT_OK);
    expect(out()).toContain('--product-name');
    expect(out()).toContain('--product-version');
  });

  it('passes product name and version into the exported artefact', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ariada-evidence-flags-'));
    try {
      const input = join(dir, 'report.json');
      const out = join(dir, 'evidence.json');
      await writeFile(input, `${JSON.stringify(REPORT, null, 2)}\n`, 'utf8');
      const { stdout, stderr } = buffers();
      const code = await run(
        [
          'evidence',
          input,
          '--out',
          out,
          '--product-name',
          'Acme Shop',
          '--product-version',
          '9.9.9',
        ],
        { stdout, stderr },
      );
      expect(code).toBe(EXIT_OK);
      const emitted = await readFile(out, 'utf8');
      expect(emitted).toContain('Acme Shop');
      expect(emitted).toContain('9.9.9');
      expect(emitted).not.toContain('Ariada scanned property set');
      expect(emitted).not.toContain('1970-01-01');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
