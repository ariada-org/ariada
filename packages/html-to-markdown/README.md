<!--
SPDX-FileCopyrightText: 2026 Agonist Development AB
SPDX-License-Identifier: EUPL-1.2
-->

# @ariada-org/html-to-markdown

Pure HTML-to-Markdown converter used to build the Markdown twin of each
built page, so visitors that ask for Markdown (for example with an
`Accept: text/markdown` header) receive the page content without the
surrounding markup. Conversion happens at build time — this package does
no network or disk access.

What it does, in order:

1. Collects page metadata (`title`, `description`, `image`) from `<meta>`
   tags and the document title.
2. Collects every `application/ld+json` block and removes it from the body.
3. Picks the `<main>` element (falling back to `<body>`).
4. Strips page chrome inside it: `header`, `nav`, `footer` and `aside`
   elements, elements with the `navigation`, `banner`, `contentinfo` or
   `complementary` roles, `script`/`style`/`noscript` elements, and skip
   links (`a[href^="#main"]`).
5. Converts the remaining HTML to Markdown.
6. Emits a YAML frontmatter block with whichever of
   `title`/`description`/`image` were found, followed by the Markdown body
   and the collected JSON-LD blocks fenced at the end.

It returns `null` when the source exceeds the byte limit (2 MiB by
default) or when the stripped visible text is under 100 characters —
an empty client-rendered shell has no meaningful twin.

## Install

```sh
pnpm add @ariada-org/html-to-markdown
```

## Usage

```ts
import { convertHtmlToMarkdown } from '@ariada-org/html-to-markdown';

const result = convertHtmlToMarkdown(html, { maxBytes: 2 * 1024 * 1024 });
if (result === null) {
  // Too large, or too little visible text after stripping chrome.
} else {
  // result.markdown    — frontmatter + body + fenced JSON-LD
  // result.tokensBefore — ceil(html.length / 4)
  // result.tokensAfter  — ceil(result.markdown.length / 4)
  // result.hasJsonLd    — whether any JSON-LD block was preserved
}
```

## Options

- `maxBytes` — maximum source size in bytes (UTF-8). Default `2 * 1024 * 1024`.
- `minChars` — minimum stripped visible text length. Default `100`.

Token counts are the coarse estimate `ceil(chars / 4)`.

## License

EUPL-1.2. Copyright Agonist Development AB. See `LICENSE`.

## Test coverage

Measured coverage for this package, alongside every other one in the
repository, is on [one generated page](../../apps/ariada-org/public/modules/test-coverage/index.html). It is rebuilt by a
repository-wide sweep, which runs each package's own coverage
task and records what it reports — including the packages that could not
report, and why.
