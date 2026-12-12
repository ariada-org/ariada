// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { describe, expect, it } from 'vitest';

import { convertHtmlToMarkdown } from './index.js';

const ARTICLE_BODY =
  'This is the substantive article text that a reader came for. ' +
  'It explains the topic in enough detail to be worth converting.';

/** Build a minimal document whose <main> holds the given inner HTML. */
function doc(mainInner: string, headExtra = ''): string {
  return `<!doctype html><html><head><title>Fixture</title>${headExtra}</head>` +
    `<body><main>${mainInner}</main></body></html>`;
}

describe('convertHtmlToMarkdown', () => {
  it('converts the main content and strips chrome nested inside main (red-proof)', () => {
    const html = doc(
      `<header><a href="/">SiteHeaderLinkText</a></header>` +
        `<nav><a href="/pricing">NavPricingLinkText</a></nav>` +
        `<aside><p>AsidePromoText</p></aside>` +
        `<div role="navigation"><p>RoleNavText</p></div>` +
        `<footer><p>FooterLegalText</p></footer>` +
        `<article><h1>Real Heading</h1><p>${ARTICLE_BODY}</p></article>`,
    );

    const result = convertHtmlToMarkdown(html);

    expect(result).not.toBeNull();
    // Red-proof: if chrome stripping were removed, every one of these
    // strings would appear in the output and this test would fail.
    expect(result?.markdown).not.toContain('NavPricingLinkText');
    expect(result?.markdown).not.toContain('SiteHeaderLinkText');
    expect(result?.markdown).not.toContain('AsidePromoText');
    expect(result?.markdown).not.toContain('RoleNavText');
    expect(result?.markdown).not.toContain('FooterLegalText');
    expect(result?.markdown).toContain('# Real Heading');
    expect(result?.markdown).toContain(ARTICLE_BODY);
  });

  it('matches the golden output for a simple article', () => {
    const html = doc(
      `<h1>Hello</h1><p>${ARTICLE_BODY}</p><p><a href="/x">A link</a></p>`,
      '<meta name="description" content="A fixture page">',
    );

    const result = convertHtmlToMarkdown(html);

    expect(result?.markdown).toBe(
      '---\n' +
        'title: "Fixture"\n' +
        'description: "A fixture page"\n' +
        '---\n' +
        '\n' +
        '# Hello\n' +
        '\n' +
        `${ARTICLE_BODY}\n` +
        '\n' +
        '[A link](/x)\n',
    );
    expect(result?.hasJsonLd).toBe(false);
  });

  it('preserves JSON-LD blocks fenced at the end', () => {
    const jsonLd = '{"@context":"https://schema.org","@type":"Article","headline":"Fixture"}';
    const html = doc(
      `<p>${ARTICLE_BODY}</p><script type="application/ld+json">${jsonLd}</script>`,
    );

    const result = convertHtmlToMarkdown(html);

    expect(result?.hasJsonLd).toBe(true);
    expect(result?.markdown.endsWith('```json\n' + jsonLd + '\n```\n')).toBe(true);
    // The JSON-LD block must not leak into the body before the article text.
    const markdown = result?.markdown ?? '';
    expect(markdown.indexOf(jsonLd)).toBeGreaterThan(markdown.indexOf(ARTICLE_BODY));
  });

  it('returns null for an empty shell', () => {
    const html =
      '<!doctype html><html><head><title>App</title></head>' +
      '<body><main><div id="root"></div></main>' +
      '<script src="/app.js"></script></body></html>';

    expect(convertHtmlToMarkdown(html)).toBeNull();
  });

  it('returns null when the stripped visible text is under 100 characters', () => {
    expect(convertHtmlToMarkdown(doc('<p>Too short.</p>'))).toBeNull();
  });

  it('returns null when the source exceeds maxBytes', () => {
    const html = doc(`<p>${ARTICLE_BODY}</p>`);
    expect(convertHtmlToMarkdown(html, { maxBytes: 10 })).toBeNull();
  });

  it('quotes frontmatter values containing colons and em dashes', () => {
    const html =
      '<!doctype html><html><head>' +
      '<title>Notes: the — long way home</title>' +
      '<meta name="description" content="Part one: beginning — middle, end">' +
      '<meta property="og:image" content="https://example.com/cover.png">' +
      `</head><body><main><p>${ARTICLE_BODY}</p></main></body></html>`;

    const result = convertHtmlToMarkdown(html);

    expect(result?.markdown.startsWith('---\n')).toBe(true);
    expect(result?.markdown).toContain('title: "Notes: the — long way home"\n');
    expect(result?.markdown).toContain(
      'description: "Part one: beginning — middle, end"\n',
    );
    expect(result?.markdown).toContain('image: "https://example.com/cover.png"\n');
  });

  it('omits frontmatter fields that are absent and strips skip links', () => {
    const html = doc(
      `<a href="#main">SkipLinkTextHere</a><p>${ARTICLE_BODY}</p>`,
      // No description / og:image in head.
    );

    const result = convertHtmlToMarkdown(html);

    expect(result?.markdown).not.toContain('SkipLinkTextHere');
    expect(result?.markdown).not.toContain('description:');
    expect(result?.markdown).not.toContain('image:');
    expect(result?.markdown).toContain('title: "Fixture"');
  });

  it('estimates tokens as ceil(chars / 4) for both counts', () => {
    const html = doc(`<p>${ARTICLE_BODY}</p>`);
    const result = convertHtmlToMarkdown(html);

    expect(result?.tokensBefore).toBe(Math.ceil(html.length / 4));
    expect(result?.tokensAfter).toBe(
      Math.ceil((result?.markdown.length ?? 0) / 4),
    );
    expect(result?.tokensAfter).toBeLessThan(result?.tokensBefore ?? 0);
  });

  it('falls back to body when there is no main element', () => {
    const html =
      '<!doctype html><html><head><title>No main</title></head>' +
      `<body><nav><a href="/x">BodyNavText</a></nav><p>${ARTICLE_BODY}</p></body></html>`;

    const result = convertHtmlToMarkdown(html);

    expect(result?.markdown).toContain(ARTICLE_BODY);
    expect(result?.markdown).not.toContain('BodyNavText');
  });
});
