// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ariadaRollup, scanBundle, scanDirectory, type HtmlScanner } from '../src/index.js';

const scanner: HtmlScanner = ({ filePath }) => ({
  filePath,
  findings: [{ filePath, ruleId: 'image-alt', severity: 'serious', message: 'Image needs text.' }],
});

describe('@ariada-org/rollup-plugin', () => {
  it('orders the files it finds by comparison, not by code unit', async () => {
    // Without a comparator, `sort` follows UTF-16 code units, and an
    // uppercase letter lands before a lowercase one. The quality analysis
    // counts a bare `sort` a reliability error — this transfer was set
    // aside twice because of it.
    const root = await mkdtemp(join(tmpdir(), 'ariada-rollup-order-'));
    try {
      await writeFile(join(root, 'B.html'), '<p>b</p>', 'utf8');
      await writeFile(join(root, 'a.html'), '<p>a</p>', 'utf8');

      const results = await scanDirectory(root);

      expect(results.map((result) => result.filePath.split('/').pop())).toEqual([
        'a.html',
        'B.html',
      ]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('scans HTML assets from a Rollup bundle', async () => {
    const results = await scanBundle({ 'index.html': { type: 'asset', fileName: 'index.html', source: '<img>' } }, scanner);

    expect(results[0]?.findings[0]?.ruleId).toBe('image-alt');
  });

  it('reports findings through the Rollup warning channel', async () => {
    const warnings: string[] = [];
    const plugin = ariadaRollup({ scanner, failOn: false }) as unknown as {
      writeBundle: (this: { warn: (message: string) => void }, options: { dir: string }, bundle: Record<string, { fileName: string; type: string; source: string }>) => Promise<void>;
    };

    await plugin.writeBundle.call({ warn: (message) => warnings.push(message) }, { dir: '.' }, {
      'bad.html': { type: 'asset', fileName: 'bad.html', source: '<img>' },
    });

    expect(warnings[0]).toContain('image-alt');
  });
});
