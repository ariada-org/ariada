// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { convertHtmlToMarkdown } from './index.js';

/** Options for {@link generateMarkdownTwins}. */
export interface GenerateMarkdownTwinsOptions {
  /** Subdirectory under the build output that receives twins. Default `_markdown`. */
  subdir?: string;
  /** Minimum stripped visible characters for a twin to be required. Default 100. */
  minChars?: number;
  /** Maximum source HTML size in bytes. Default 2 MiB. */
  maxBytes?: number;
  /**
   * Build-relative path prefixes or exact paths to skip.
   * Default: `404.html` and the copied prebuilt `modules/` reports.
   */
  exclude?: string[];
  /** Minimum site-median token ratio (before/after) the build must reach. Default 2. */
  minMedianRatio?: number;
}

/** What a walker run produced. */
export interface GenerateMarkdownTwinsResult {
  /** Twin paths relative to the build output directory. */
  twins: string[];
  /** Pages deliberately skipped (excluded, oversize, or under the size floor). */
  skipped: string[];
  /** Median tokensBefore/tokensAfter across twins, or null when there are none. */
  medianRatio: number | null;
}

const DEFAULT_EXCLUDE = ['404.html', 'modules/'];

/** Rough visible-text length, used only to tell "too small" from "should have twinned". */
function visibleChars(html: string): number {
  const text = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ');
  return text.replace(/\s+/g, ' ').trim().length;
}

function isExcluded(relPosix: string, exclude: string[]): boolean {
  return exclude.some((rule) => relPosix === rule.replace(/\/$/, '') || relPosix.startsWith(rule.endsWith('/') ? rule : `${rule}/`));
}

async function htmlFilesUnder(dir: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (current: string): Promise<void> => {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && entry.name === 'index.html') found.push(full);
    }
  };
  await walk(dir);
  return found.sort((left, right) => left.localeCompare(right, 'en'));
}

/**
 * Walk a finished Astro build output and write a Markdown twin beside every
 * index page, into `<subdir>/` mirroring the page path, with a `.meta.json`
 * sidecar carrying the token estimates. Throws (failing the build) when a
 * page with real content got no twin, or when the site-median token ratio
 * falls under `minMedianRatio` — the twin that is not smaller than its page
 * is chrome kept, not value added.
 */
export async function generateMarkdownTwins(
  distDir: string,
  opts: GenerateMarkdownTwinsOptions = {},
): Promise<GenerateMarkdownTwinsResult> {
  const subdir = opts.subdir ?? '_markdown';
  const minChars = opts.minChars ?? 100;
  const maxBytes = opts.maxBytes ?? 2 * 1024 * 1024;
  const exclude = opts.exclude ?? DEFAULT_EXCLUDE;
  const minMedianRatio = opts.minMedianRatio ?? 2;

  const twins: string[] = [];
  const skipped: string[] = [];
  const ratios: number[] = [];

  for (const file of await htmlFilesUnder(distDir)) {
    const rel = relative(distDir, file).split(sep).join('/');
    if (rel.startsWith(`${subdir}/`) || isExcluded(rel, exclude)) {
      skipped.push(rel);
      continue;
    }
    const html = await readFile(file, 'utf8');
    const converted = convertHtmlToMarkdown(html, { maxBytes, minChars });
    if (converted === null) {
      if (visibleChars(html) >= minChars && Buffer.byteLength(html, 'utf8') <= maxBytes) {
        throw new Error(
          `markdown twins: ${rel} has ${visibleChars(html)} visible characters but produced no twin`,
        );
      }
      skipped.push(rel);
      continue;
    }
    const twinRel = `${subdir}/${rel.replace(/index\.html$/, 'index.md')}`;
    const twinPath = join(distDir, twinRel);
    await mkdir(dirname(twinPath), { recursive: true });
    await writeFile(twinPath, converted.markdown, 'utf8');
    await writeFile(
      `${twinPath}.meta.json`,
      JSON.stringify({ tokensBefore: converted.tokensBefore, tokensAfter: converted.tokensAfter }),
      'utf8',
    );
    twins.push(twinRel);
    if (converted.tokensAfter > 0) ratios.push(converted.tokensBefore / converted.tokensAfter);
  }

  const medianRatio = ratios.length === 0
    ? null
    : [...ratios].sort((a, b) => a - b)[Math.floor(ratios.length / 2)] ?? null;
  if (medianRatio !== null && medianRatio < minMedianRatio) {
    throw new Error(
      `markdown twins: site-median token ratio ${medianRatio.toFixed(2)} is under the required ${minMedianRatio} — chrome is not being stripped`,
    );
  }

  return { twins, skipped, medianRatio };
}
