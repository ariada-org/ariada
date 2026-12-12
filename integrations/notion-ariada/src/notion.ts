// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/notion.js` and `dist/src/notion.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { Client } from "@notionhq/client";
import type { NotionAdapter } from "./types.js";

export function createNotionAdapter(accessToken: string): NotionAdapter {
  const client = new Client({ auth: accessToken });
  return {
    async queryByFingerprint(databaseId, fingerprint) {
      const result = await client.databases.query({ database_id: databaseId, filter: { property: "Fingerprint", rich_text: { equals: fingerprint } }, page_size: 1 });
      const page = result.results?.[0];
      return page ? { id: page.id, url: page.url } : null;
    },
    async createPage(databaseId, properties) {
      const page = await client.pages.create({ parent: { database_id: databaseId }, properties });
      return { id: page.id, url: page.url };
    },
    async updatePage(pageId, properties) {
      const page = await client.pages.update({ page_id: pageId, properties });
      return { id: page.id, url: page.url };
    }
  };
}
