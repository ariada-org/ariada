// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/renderer.js` and `dist/renderer.d.ts`. The source this
// was built from was never committed; the compiled output is `tsc` with the
// types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.

import { ARIADA_IMPACTS, type AdaptiveCard, type AriadaFinding, type AriadaImpact, type FindingsSummaryOptions, type FindingsSummaryView, type ParsedAriadaScan } from './types.js';

const IMPACT_RANK: Record<AriadaImpact, number> = {
  critical: 4,
  serious: 3,
  moderate: 2,
  minor: 1,
};

const SCORE_PENALTY: Record<AriadaImpact, number> = {
  critical: 30,
  serious: 15,
  moderate: 5,
  minor: 1,
};

function safeText(value: string, maxLength: number = 500): string {
  return value
    // eslint-disable-next-line no-control-regex -- this pattern strips control characters from rendered text; the range is its subject.
    .replace(/[\u0000-\u001f\u007f]/gu, ' ')
    .replace(/[<>]/gu, (character) => (character === '<' ? '(' : ')'))
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, maxLength);
}

function validateReportUrl(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '') {
    throw new TypeError('reportUrl must be an HTTPS URL without credentials');
  }
  return parsed.toString();
}

function compareFindings(left: AriadaFinding, right: AriadaFinding): number {
  const impact = IMPACT_RANK[right.severity] - IMPACT_RANK[left.severity];
  if (impact !== 0)
    return impact;
  const rule = left.ruleId.localeCompare(right.ruleId, 'en');
  if (rule !== 0)
    return rule;
  const message = left.message.localeCompare(right.message, 'en');
  if (message !== 0)
    return message;
  return (left.selector ?? '').localeCompare(right.selector ?? '', 'en');
}

export function calculateAriadaScore(result: ParsedAriadaScan): number {
  let score = 100;
  for (const impact of ARIADA_IMPACTS) {
    score -= result.summary.byImpact[impact] * SCORE_PENALTY[impact];
  }
  return Math.max(0, Math.min(100, score));
}

export function createFindingsSummary(result: ParsedAriadaScan, options: FindingsSummaryOptions = {}): FindingsSummaryView {
  const maxFindings = options.maxFindings ?? 5;
  if (!Number.isSafeInteger(maxFindings) || maxFindings < 1 || maxFindings > 10) {
    throw new TypeError('maxFindings must be an integer from 1 through 10');
  }
  const reportUrl = validateReportUrl(options.reportUrl);
  const topFindings = [...result.findings]
    .sort(compareFindings)
    .slice(0, maxFindings)
    .map((finding) => ({
      ...finding,
      ruleId: safeText(finding.ruleId, 256),
      message: safeText(finding.message),
      ...(finding.selector === undefined
        ? {}
        : { selector: safeText(finding.selector, 256) }),
    }));
  return {
    gate: result.gate,
    score: calculateAriadaScore(result),
    url: result.url,
    completedAt: result.completedAt,
    summary: result.summary,
    topFindings,
    ...(result.scanId === undefined ? {} : { scanId: result.scanId }),
    ...(reportUrl === undefined ? {} : { reportUrl }),
  };
}

export function renderFindingsSummary(result: ParsedAriadaScan, options: FindingsSummaryOptions = {}): AdaptiveCard {
  const view = createFindingsSummary(result, options);
  const counts = view.summary.byImpact;
  const facts = [
    { title: 'Gate', value: view.gate.toUpperCase() },
    { title: 'Score', value: `${view.score}/100` },
    { title: 'Total', value: String(view.summary.total) },
    { title: 'Critical', value: String(counts.critical) },
    { title: 'Serious', value: String(counts.serious) },
    { title: 'Moderate', value: String(counts.moderate) },
    { title: 'Minor', value: String(counts.minor) },
  ];
  const findingItems = view.topFindings.map((finding) => ({
    type: 'TextBlock',
    text: `[${finding.severity.toUpperCase()}] ${finding.ruleId}: ${finding.message}` +
      (finding.selector === undefined ? '' : ` (${finding.selector})`),
    wrap: true,
    spacing: 'Small',
  }));
  const body = [
    {
      type: 'TextBlock',
      text: `Accessibility gate: ${view.gate.toUpperCase()}`,
      weight: 'Bolder',
      size: 'Large',
      color: view.gate === 'pass' ? 'Good' : 'Attention',
    },
    {
      type: 'TextBlock',
      text: safeText(view.url, 2048),
      wrap: true,
      isSubtle: true,
    },
    { type: 'FactSet', facts },
    ...(findingItems.length === 0
      ? [
        {
          type: 'TextBlock',
          text: 'No findings were reported at the configured gate.',
          wrap: true,
        },
      ]
      : [
        {
          type: 'TextBlock',
          text: 'Top findings',
          weight: 'Bolder',
          spacing: 'Medium',
        },
        ...findingItems,
      ]),
  ];
  const actions = view.reportUrl === undefined
    ? undefined
    : [{ type: 'Action.OpenUrl', title: 'Open full Ariada report', url: view.reportUrl }];
  return {
    $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.5',
    body,
    ...(actions === undefined ? {} : { actions }),
  };
}
