// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { parseHTML } from 'linkedom';
import TurndownService from 'turndown';

/** Options for {@link convertHtmlToMarkdown}. */
export interface ConvertHtmlToMarkdownOptions {
  /** Maximum source size in UTF-8 bytes. Default is 2 MiB (2097152). */
  maxBytes?: number;
  /** Minimum stripped visible text length, in characters. Default is 100. */
  minChars?: number;
}

/** Result of {@link convertHtmlToMarkdown}. */
export interface ConvertHtmlToMarkdownResult {
  /** YAML frontmatter (when metadata was found) + Markdown body + fenced JSON-LD blocks. */
  markdown: string;
  /** Coarse token estimate for the source HTML: ceil(chars / 4). */
  tokensBefore: number;
  /** Coarse token estimate for the Markdown: ceil(chars / 4). */
  tokensAfter: number;
  /** Whether at least one `application/ld+json` block was preserved. */
  hasJsonLd: boolean;
}

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MIN_CHARS = 100;

const CHROME_SELECTOR =
  'header, nav, footer, aside, ' +
  '[role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"], ' +
  'script, style, noscript, a[href^="#main"]';

/** Coarse token estimate shared by both counts: ceil(chars / 4). */
function estimateTokens(chars: number): number {
  return Math.ceil(chars / 4);
}

/** The slice of the linkedom element surface this module relies on. */
interface DomElementLike {
  textContent: string | null;
  remove(): void;
}

/** linkedom's NodeList has no typed iterator, so narrow it once, here. */
function elementList(list: unknown): DomElementLike[] {
  return Array.from(list as Iterable<DomElementLike>);
}

/** First non-empty trimmed `content` of a meta element matching the query. */
function metaContent(doc: ReturnType<typeof parseHTML>['document'], selector: string): string | undefined {
  const el = doc.querySelector(selector);
  const value = el?.getAttribute('content')?.trim();
  return value ? value : undefined;
}

/**
 * Convert an HTML document to a Markdown twin.
 *
 * Pure function: no network or disk access. Picks `<main>` (falling back to
 * `<body>`), strips page chrome by structural signals, emits YAML
 * frontmatter from `title`/`description`/`image` metadata when present, and
 * appends any JSON-LD blocks fenced at the end.
 *
 * Returns `null` when the source exceeds `maxBytes` (default 2 MiB) or when
 * the stripped visible text is under `minChars` (default 100) characters —
 * such pages are empty shells with nothing meaningful to twin.
 */
export function convertHtmlToMarkdown(
  html: string,
  opts: ConvertHtmlToMarkdownOptions = {},
): ConvertHtmlToMarkdownResult | null {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const minChars = opts.minChars ?? DEFAULT_MIN_CHARS;

  if (new TextEncoder().encode(html).length > maxBytes) {
    return null;
  }

  const { document } = parseHTML(html);

  // Metadata, in priority order: Open Graph first, then plain meta/title.
  const title =
    metaContent(document, 'meta[property="og:title"]') ??
    document.title?.trim() ??
    metaContent(document, 'title');
  const description =
    metaContent(document, 'meta[name="description"]') ??
    metaContent(document, 'meta[property="og:description"]');
  const image = metaContent(document, 'meta[property="og:image"]');

  // JSON-LD payloads, collected before scripts are stripped below.
  const jsonLdBlocks: string[] = [];
  for (const script of elementList(document.querySelectorAll('script[type="application/ld+json"]'))) {
    const text = script.textContent?.trim();
    if (text) {
      jsonLdBlocks.push(text);
    }
  }

  const root =
    document.querySelector('main') ?? document.body ?? document.documentElement;
  if (!root) {
    return null;
  }

  // Strip chrome inside the chosen root. The root itself is never removed:
  // querySelectorAll only returns descendants.
  for (const el of elementList(root.querySelectorAll(CHROME_SELECTOR))) {
    el.remove();
  }

  const visibleText = (root.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (visibleText.length < minChars) {
    return null;
  }

  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced' });
  const body = turndown.turndown(root as never).trim();

  const frontmatterLines: string[] = [];
  if (title) {
    frontmatterLines.push(`title: ${JSON.stringify(title)}`);
  }
  if (description) {
    frontmatterLines.push(`description: ${JSON.stringify(description)}`);
  }
  if (image) {
    frontmatterLines.push(`image: ${JSON.stringify(image)}`);
  }
  const frontmatter =
    frontmatterLines.length > 0 ? `---\n${frontmatterLines.join('\n')}\n---\n\n` : '';

  const jsonLdSection = jsonLdBlocks
    .map((block) => '```json\n' + block + '\n```')
    .join('\n\n');

  const markdown =
    frontmatter +
    body +
    (jsonLdSection ? `\n\n${jsonLdSection}` : '') +
    '\n';

  return {
    markdown,
    tokensBefore: estimateTokens(html.length),
    tokensAfter: estimateTokens(markdown.length),
    hasJsonLd: jsonLdBlocks.length > 0,
  };
}
