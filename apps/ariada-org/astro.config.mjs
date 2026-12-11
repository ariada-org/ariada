// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

/*
 * ariada.org — OSS Commons publisher for @ariada-org/* rule packs.
 *
 * Static build for Cloudflare Pages. No client-side hydration; HTML+CSS,
 * system fonts. The one script is public/consent.js: a consent banner that
 * loads Google Analytics 4 only after the visitor accepts (decision
 * 2026-12-11, founder: analytics on all Ariada sites). No ads, no trackers.
 */
export default defineConfig({
  site: "https://ariada.org",
  output: "static",
  integrations: [
    sitemap({
      changefreq: "monthly",
      priority: 0.7,
      lastmod: new Date(),
    }),
  ],
  trailingSlash: "never",
  build: {
    assets: "_assets",
    inlineStylesheets: "always",
  },
  compressHTML: true,
});
