// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/sync.js` and `dist/src/sync.d.ts`. The source this
// was built from was never committed; the compiled output is `tsc` with the
// types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.

import { mapFinding } from "./mapper.js";
import type { AriadaReport, NotionAdapter, SyncResult } from "./types.js";

export async function syncReport(report: AriadaReport, databaseId: string, adapter: NotionAdapter): Promise<SyncResult> {
  const result: SyncResult = { created: 0, updated: 0, pages: [] };
  for (const finding of report.findings) {
    const mapped = mapFinding(finding, report.reportUrl);
    const existing = await adapter.queryByFingerprint(databaseId, mapped.fingerprint);
    const page = existing
      ? await adapter.updatePage(existing.id, mapped.properties)
      : await adapter.createPage(databaseId, mapped.properties);
    if (existing)
      result.updated += 1;
    else
      result.created += 1;
    result.pages.push(page);
  }
  return result;
}
