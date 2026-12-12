// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB)
// SPDX-License-Identifier: EUPL-1.2

import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { generateMarkdownTwins } from './build.js';

const created: string[] = [];
afterEach(async () => {
  while (created.length) await rm(created.pop()!, { recursive: true, force: true });
});

async function distWith(pages: Record<string, string>): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'md-twins-'));
  created.push(dir);
  for (const [rel, html] of Object.entries(pages)) {
    const full = join(dir, rel);
    await mkdir(join(full, '..'), { recursive: true });
    await writeFile(full, html);
  }
  return dir;
}

const CHROME = `<header><nav>${'Navigation link text '.repeat(40)}</nav></header>`;
const FOOTER = `<footer>${'Footer legal text '.repeat(40)}</footer>`;
const ARTICLE = `<main><h1>Heading</h1><p>${'A meaningful paragraph about accessibility practice. '.repeat(12)}</p></main>`;

describe('generateMarkdownTwins', () => {
  it('writes twins and sidecars, skips 404 and tiny pages', async () => {
    const dist = await distWith({
      'index.html': `<!doctype html><html><head><title>Home</title><meta name="description" content="Home page"></head><body>${CHROME}${ARTICLE}${FOOTER}</body></html>`,
      'about/index.html': `<!doctype html><html><head><title>About</title></head><body>${CHROME}${ARTICLE}${FOOTER}</body></html>`,
      '404.html': '<!doctype html><html><body>not found</body></html>',
      'tiny/index.html': '<!doctype html><html><body><main>hi</main></body></html>',
    });

    const result = await generateMarkdownTwins(dist);

    expect([...result.twins].sort((a, b) => a.localeCompare(b, 'en'))).toEqual(['_markdown/about/index.md', '_markdown/index.md']);
    // 404.html is outside the walker's index-page scope entirely.
    expect(result.twins).not.toContain('_markdown/404.md');
    expect(result.skipped).toContain('tiny/index.html');
    const meta = JSON.parse(await readFile(join(dist, '_markdown/index.md.meta.json'), 'utf8')) as {
      tokensBefore: number;
      tokensAfter: number;
    };
    expect(meta.tokensBefore).toBeGreaterThan(meta.tokensAfter);
    const twin = await readFile(join(dist, '_markdown/index.md'), 'utf8');
    expect(twin).not.toContain('Navigation link text');
    expect(twin).toContain('meaningful paragraph');
  });

  it('throws when the median token ratio shows chrome survived', async () => {
    const dist = await distWith({
      'index.html': `<!doctype html><html><head><title>T</title></head><body><main><p>${'Plain text with almost no markup at all. '.repeat(10)}</p></main></body></html>`,
    });
    await expect(generateMarkdownTwins(dist)).rejects.toThrow(/site-median token ratio/);
  });

  it('throws when a contentful page produces no twin', async () => {
    const dist = await distWith({
      // Visible text lives in the header chrome; stripped <main> is tiny,
      // so the converter returns null while the page is not a shell.
      'index.html': `<!doctype html><html><head><title>T</title></head><body><header>${'Header words that are not the article. '.repeat(10)}</header><main><p>tiny</p></main></body></html>`,
    });
    await expect(generateMarkdownTwins(dist)).rejects.toThrow(/produced no twin/);
  });
});
