// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/mapper.js` and `dist/src/mapper.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { createHash } from "node:crypto";
import type { AriadaFinding, MappedFinding, NotionPageProperties } from "./types.js";

export function findingFingerprint(finding: AriadaFinding): string {
  const identity = [finding.ruleId, finding.pageUrl, finding.selector ?? "", finding.html ?? ""].join("\u001f");
  return createHash("sha256").update(identity).digest("hex");
}

const safe = (value: string): string => value.slice(0, 2000);

export function mapFinding(finding: AriadaFinding, reportUrl?: string): MappedFinding {
  const fingerprint = findingFingerprint(finding);
  const severity = (finding.severity ?? "unknown").toLowerCase();
  const status = (finding.status ?? "open").toLowerCase();
  const title = `${finding.ruleId}: ${finding.title ?? finding.pageUrl}`;
  const properties: NotionPageProperties = {
    Title: { title: [{ text: { content: safe(title) } }] },
    Severity: { select: { name: severity } },
    "Rule ID": { rich_text: [{ text: { content: safe(finding.ruleId) } }] },
    "WCAG SC": { rich_text: [{ text: { content: safe([...(finding.wcag ?? []), ...(finding.en301549 ?? [])].join(", ")) } }] },
    Selector: { rich_text: [{ text: { content: safe(finding.selector ?? "") } }] },
    Status: { select: { name: status } },
    Fingerprint: { rich_text: [{ text: { content: fingerprint } }] },
    "Report URL": { url: reportUrl ?? null }
  };
  return { fingerprint, properties };
}

export function databaseSchema(): Record<string, unknown> {
  return {
    Title: { title: {} }, Severity: { select: { options: ["critical", "serious", "moderate", "minor", "unknown"].map(name => ({ name })) } },
    "Rule ID": { rich_text: {} }, "WCAG SC": { rich_text: {} }, Selector: { rich_text: {} },
    Status: { select: { options: ["open", "resolved", "ignored"].map(name => ({ name })) } },
    Fingerprint: { rich_text: {} }, "Report URL": { url: {} }
  };
}
