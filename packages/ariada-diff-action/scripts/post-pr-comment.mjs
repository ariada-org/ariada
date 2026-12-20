// SPDX-License-Identifier: EUPL-1.2
//
// PR-comment payload builder. Invoked via actions/github-script from a
// consumer workflow that has already granted `pull-requests: write`.
// This file is a self-contained ESM module — it does not require the
// Octokit instance at import time so it can be unit-tested locally.

/**
 * @typedef {{ ruleId: string, severity: string, selector: string, wcagSc?: string, occurrences?: number }} Finding
 * @typedef {{ new: Finding[], pre_existing?: Finding[], resolved?: Finding[] }} Classification
 */

/**
 * Renders a rich Markdown PR-comment for the differential accessibility gate.
 * Follows the SonarCloud / Codecov PR-decoration pattern:
 *   - Summary table first (gate status, new, pre-existing, resolved)
 *   - Per-finding rows with direct severity, rule, and criterion
 *   - Report link if provided
 *   - Decision ID footer for audit trail
 *
 * @param {{
 *   result: string,
 *   counts: { new: number, pre_existing: number, resolved: number },
 *   decision_id: string,
 *   report_url?: string,
 *   recommended_action: string,
 *   classification?: Classification
 * }} decision
 * @returns {string}
 */
export function renderPrComment(decision) {
  const emoji =
    decision.result === 'pass' ? '✅' : decision.result === 'fail' ? '❌' : '⚠️';

  const { new: newCount, pre_existing: preCount, resolved: resolvedCount } =
    decision.counts;

  const lines = [
    `## ${emoji} Accessibility diff gate — \`${decision.result}\``,
    '',
    // Summary table — SonarCloud / Codecov pattern
    '| Metric | Value |',
    '|--------|-------|',
    `| Gate status | ${emoji} \`${decision.result}\` |`,
    `| New violations (this branch) | **${newCount}** |`,
    `| Pre-existing (not blocking) | ${preCount} |`,
    `| Resolved by this PR | ${resolvedCount} |`,
    '',
    decision.recommended_action,
  ];

  lines.push(...newFindingsLines(newCount, decision.classification));
  lines.push(...triageLines(decision.triage));

  if (decision.report_url) {
    lines.push('', `[Full report &#8594;](${decision.report_url})`);
  }

  lines.push('', `---`, `_Decision ID: \`${decision.decision_id}\` &middot; engine: stub (OSS equality classifier)_`);

  return lines.join('\n');
}

/**
 * The per-finding table — only when there are new findings with a classification.
 * @param {number} newCount
 * @param {Classification | undefined} classification
 * @returns {string[]}
 */
function newFindingsLines(newCount, classification) {
  const found = classification && classification.new;
  if (!(newCount > 0 && found && found.length > 0)) return [];
  const lines = [
    '',
    '### New findings (must fix to merge)',
    '',
    '| Severity | Rule | WCAG criterion | Occurrences |',
    '|----------|------|----------------|-------------|',
  ];
  for (const f of found) {
    const sev = f.severity ?? 'unknown';
    const rule = f.ruleId ?? '—';
    const criterion = f.wcagSc ? `SC ${f.wcagSc}` : '—';
    const occ = f.occurrences ?? 1;
    lines.push(`| ${sev} | \`${rule}\` | ${criterion} | ${occ} |`);
  }
  return lines;
}

/**
 * Text from the scanned page, prepared to sit inside one code span in a table
 * cell. GitHub renders code literally — no HTML, no @mention, no autolinked
 * URL or issue number — which entity escaping alone does not achieve (an
 * escaped `@` still becomes a mention). Backticks would end the span, so they
 * become quotes; pipes would end the cell, so they are escaped.
 * @param {unknown} value
 * @returns {string}
 */
function codeCell(value) {
  return String(value).replace(/[\r\n]/g, ' ').replace(/`/g, "'").replace(/\|/g, '\\|');
}

/**
 * The triage table (elements judged not meaningful) and the one-line triage summary.
 * @param {any} triage
 * @returns {string[]}
 */
function triageLines(triage) {
  if (!triage) return [];
  const lines = [];
  const judged = triage.judgedNotMeaningful;
  if (Array.isArray(judged) && judged.length > 0) {
    lines.push(
      '',
      '### Triage — new elements judged not meaningful',
      '',
      '| Element | Kind | Text | Probability it describes |',
      '|---------|------|------|--------------------------|',
    );
    for (const entry of judged) {
      const text = codeCell(String(entry.text ?? '—').replace(/[|\r\n]/g, ' ').slice(0, 80));
      const probability =
        typeof entry.probability === 'number' ? entry.probability.toFixed(2) : '—';
      lines.push(
        `| \`${codeCell(entry.selector ?? '—')}\` | \`${codeCell(entry.kind ?? '—')}\` | \`${text}\` | ${probability} |`,
      );
    }
  }
  lines.push(
    '',
    `_Triage: provider ${triage.provider ?? '—'} -> ${triage.host ?? '—'}, ${triage.bytesSent ?? 0} bytes sent, ${triage.evaluated ?? 0} evaluated, ${judged?.length ?? 0} not meaningful, ${(triage.unevaluated ?? []).length} unevaluated._`,
  );
  return lines;
}
