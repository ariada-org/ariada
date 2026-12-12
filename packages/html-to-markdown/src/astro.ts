// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { fileURLToPath } from 'node:url';

import { generateMarkdownTwins, type GenerateMarkdownTwinsOptions } from './build.js';

/** The build-done hook surface this integration uses. */
interface AstroBuildDoneOptions {
  dir: URL;
}

/** The slice of Astro's integration shape this module returns. */
export interface MarkdownTwinsIntegrationLike {
  name: string;
  hooks: {
    'astro:build:done': (options: AstroBuildDoneOptions) => Promise<void>;
  };
}

/**
 * Astro integration that generates Markdown twins at the end of every build,
 * from the finished HTML in the same run — so a twin can never be a stale
 * hand-maintained copy. A build whose twins fail the ratio guard fails with
 * them, on purpose.
 */
export function markdownTwins(options: GenerateMarkdownTwinsOptions = {}): MarkdownTwinsIntegrationLike {
  return {
    name: '@ariada-org/html-to-markdown',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        await generateMarkdownTwins(fileURLToPath(dir), options);
      },
    },
  };
}

export default markdownTwins;
