// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import type { MultiDomainReport } from '@ariada-org/core-engine';
import { escapeHtml } from '@ariada-org/scan-report-html';

import {
  collectSupplierLetterData,
  type SupplierLetterOptions,
} from './render-multi-domain-report.js';

/**
 * The multi-domain report renderer now lives in `@ariada-org/scan-report-html`
 * — the single rendering home shared by the CLI, the GitHub Action, and any
 * future surface (no divergent per-surface renderers). This module re-exports
 * it under the CLI's existing name so callers are unchanged.
 */
export { renderMultiDomainReport as renderMultiDomainReportHtml } from '@ariada-org/scan-report-html';

/**
 * Render the supplier letter (B1.2) as a standalone HTML document: the same
 * content as {@link buildSupplierLetter} — systemic defects with legal
 * references, affected organisations and sites, date, method, reproduction —
 * as a minimal semantic page (lang attribute, main landmark, one h1) that
 * can be sent as-is or printed to PDF by the caller.
 *
 * @param report - the multi-domain report to take systemic defects from
 * @param options - letter language and measurement metadata
 * @returns the HTML document, or null when nothing is systemic
 */
export function renderSupplierLetterHtml(
  report: MultiDomainReport,
  options: SupplierLetterOptions = {},
): string | null {
  const data = collectSupplierLetterData(report, options);
  if (!data) return null;
  const { labels } = data;

  const metaRows: Array<readonly [string, string]> = [
    [labels.dateLabel, data.measuredAt],
    [labels.methodLabel, data.method],
    [labels.reproductionLabel, data.reproduction],
  ];
  if (data.affectedOrganisations !== undefined) {
    metaRows.push([labels.organisationsLabel, String(data.affectedOrganisations)]);
  }
  metaRows.push([labels.sitesLabel, String(data.siteCount)]);

  const defects = data.defects
    .map((defect) => {
      const legal =
        defect.legalReferences.length > 0
          ? defect.legalReferences.join('; ')
          : labels.legalNone;
      return `      <li>
        <p><strong>${escapeHtml(labels.ruleLabel)}:</strong> ${escapeHtml(defect.domain)}/${escapeHtml(defect.ruleId)}</p>
        <p>${escapeHtml(labels.affectedLabel)} (${defect.affectedSites.length}): ${escapeHtml(defect.affectedSites.join(', '))}</p>
        <p>${escapeHtml(labels.legalLabel)}: ${escapeHtml(legal)}</p>
      </li>`;
    })
    .join('\n');

  const meta = metaRows
    .map(([term, value]) => `      <dt>${escapeHtml(term)}</dt>\n      <dd>${escapeHtml(value)}</dd>`)
    .join('\n');

  return `<!doctype html>
<html lang="${data.locale}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(labels.heading)}</title>
</head>
<body>
  <main>
    <h1>${escapeHtml(labels.heading)}</h1>
    <p>${escapeHtml(labels.intro)}</p>
    <dl>
${meta}
    </dl>
    <h2>${escapeHtml(labels.defectsHeading)}</h2>
    <ol>
${defects}
    </ol>
    <p>${escapeHtml(labels.closing)}</p>
  </main>
</body>
</html>
`;
}
