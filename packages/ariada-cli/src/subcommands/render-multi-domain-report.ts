// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import type { MultiDomainReport } from '@ariada-org/core-engine';

/**
 * Render a multi-domain report as plain text for the terminal: a site-by-domain
 * grid of finding counts, the cross-domain interactions, and the cross-site axis
 * (problems that repeat across sites, and problems where sites diverge).
 *
 * Pure and deterministic — given a report it returns the same string, with no I/O
 * — so it is straightforward to snapshot-test and to drive from any capture path.
 *
 * When the report carries systemic (platform) defects, a ready-to-send supplier
 * letter (B1.2) is appended as the last section. The letter says only what the
 * report itself contains; measurement metadata the report shape does not carry
 * (date, affected-organisation count, the reproducing command) arrives through
 * `options` and is reported as not stated when absent — never invented.
 *
 * @param report - the multi-domain report to render
 * @param options - supplier-letter options (locale, measurement metadata)
 * @returns the report as plain text, ending with a newline
 */
export function renderMultiDomainReport(
  report: MultiDomainReport,
  options: SupplierLetterOptions = {},
): string {
  const lines: string[] = [];
  lines.push('ariada multi-domain scan');
  lines.push('');
  lines.push(renderGrid(report));

  const interactions = renderInteractions(report);
  if (interactions) {
    lines.push('');
    lines.push(interactions);
  }

  const crossSite = renderCrossSite(report);
  if (crossSite) {
    lines.push('');
    lines.push(crossSite);
  }

  const triage = renderTriage(report);
  if (triage) {
    lines.push('');
    lines.push(triage);
  }

  const letter = buildSupplierLetter(report, options);
  if (letter) {
    lines.push('');
    lines.push(letter);
  }

  lines.push('');
  return `${lines.join('\n')}\n`;
}

/**
 * What one cell says: what was found, and what nobody could decide.
 *
 * @param findings - the findings for one site and one domain
 * @returns the cell text
 */
function cellLabel(findings: readonly { needsReview?: boolean }[]): string {
  const decided = findings.filter((f) => f.needsReview !== true).length;
  const undecided = findings.length - decided;
  if (decided === 0 && undecided === 0) return 'pass';
  if (decided === 0) return `${undecided} to review`;
  if (undecided === 0) return `${decided} found`;
  return `${decided} found, ${undecided} to review`;
}

/**
 * The triage transparency section: which provider judged, which host
 * received the data, how many bytes were sent, and what was left
 * unevaluated with its reason. Absent when no triage pass ran.
 */
function renderTriage(report: MultiDomainReport): string | undefined {
  if (report.triage === undefined) return undefined;
  const lines = [
    'Triage (semantic review — needs-review findings in the grid are questions, not violations):',
  ];
  for (const site of report.sites) {
    const section = report.triage[site];
    if (section === undefined) continue;
    lines.push(
      `  ${site}: provider ${section.provider} -> ${section.host}, ${section.bytesSent} bytes sent, ${section.evaluated} evaluated, ${section.scored} scored, ${section.unevaluated.length} unevaluated`,
    );
    for (const entry of section.unevaluated) {
      const detail = entry.detail === undefined ? '' : ` — ${entry.detail}`;
      lines.push(`    unevaluated ${entry.selector} (${entry.ruleId}): ${entry.reason}${detail}`);
    }
  }
  return lines.length > 1 ? lines.join('\n') : undefined;
}

/**
 * The grid: one row per site, one column per domain, each cell the count of
 * findings for that site-and-domain pair. A zero-finding cell reads as a pass.
 *
 * Decided findings and undecided ones are counted apart. An analyser marks a
 * finding `needsReview` when it could not determine the answer — contrast
 * against a background it cannot resolve, say — and printing "11 found" over
 * eleven of those tells a reader their page has eleven problems when what it
 * has is eleven places nobody could measure.
 *
 * That happened on this project's own site, and the two status chips that came
 * back at 4.88:1 are the reason the distinction is kept rather than the
 * undecided ones simply dropped: they are close enough to the threshold that a
 * person should look.
 */
function renderGrid(report: MultiDomainReport): string {
  const domainHeaders = report.domains;
  const siteColWidth = Math.max(4, ...report.sites.map((s) => s.length));
  // The widest cell, not the widest header: a cell reading "3 found, 11 to
  // review" is longer than any domain name and would push the row past its
  // column, which is the table looking broken in the one place it is saying
  // something unusual.
  const labels = report.sites.flatMap((site) =>
    domainHeaders.map((domain) => cellLabel(report.grid[site]?.[domain] ?? [])),
  );
  const cellWidth = Math.max(8, ...domainHeaders.map((d) => d.length), ...labels.map((l) => l.length));

  const header = [
    pad('site', siteColWidth),
    ...domainHeaders.map((d) => pad(d, cellWidth)),
  ].join('  ');
  const divider = '-'.repeat(header.length);

  const rows = report.sites.map((site) => {
    const cells = domainHeaders.map((domain) => {
      return pad(cellLabel(report.grid[site]?.[domain] ?? []), cellWidth);
    });
    return [pad(site, siteColWidth), ...cells].join('  ');
  });

  return [header, divider, ...rows].join('\n');
}

/**
 * The cross-domain interactions: each predicted conflict or synergy between two
 * domains on a shared element, with the effect of remediating one on the other.
 */
function renderInteractions(report: MultiDomainReport): string | undefined {
  if (report.interactions.length === 0) return undefined;
  const lines = ['Cross-domain interactions:'];
  for (const interaction of report.interactions) {
    const pair = interaction.domains.join(' <-> ');
    lines.push(`  [${interaction.type}] ${pair} on ${interaction.elementKey}`);
    lines.push(`      ${interaction.predictedEffect}`);
  }
  return lines.join('\n');
}

/**
 * The cross-site axis: problems systemic across the brand (failing on several
 * sites) and divergences (failing on some sites while passing on others).
 */
function renderCrossSite(report: MultiDomainReport): string | undefined {
  const { systemic, divergence } = report.crossSite;
  if (systemic.length === 0 && divergence.length === 0) return undefined;

  const lines = ['Cross-site:'];
  for (const issue of systemic) {
    lines.push(
      `  systemic — ${issue.domain}/${issue.ruleId} on all ${issue.affectedSites.length} sites`,
    );
  }
  for (const d of divergence) {
    lines.push(
      `  divergence — ${d.domain}/${d.ruleId}: fails on ${d.failingSites.join(', ')}; ` +
        `passes on ${d.passingSites.join(', ')}`,
    );
  }
  return lines.join('\n');
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : value + ' '.repeat(width - value.length);
}

/** Languages the supplier letter is written in: Swedish, English as variant. */
export type SupplierLetterLocale = 'sv' | 'en';

/**
 * Measurement metadata for the supplier letter. The multi-domain report shape
 * carries none of these, so the caller supplies what it knows; anything absent
 * is stated in the letter as not given in the underlying material.
 */
export interface SupplierLetterOptions {
  /** Letter language. Defaults to Swedish. */
  locale?: SupplierLetterLocale;
  /** Date of the measurement, as an ISO date string. */
  measuredAt?: string;
  /** How the measurement was taken. Defaults to the scan that produced the report. */
  method?: string;
  /** Command or link that reproduces the measurement. */
  reproduction?: string;
  /**
   * Number of affected organisations. A report knows sites, not the
   * organisations behind them, so this is never derived from the site count.
   */
  affectedOrganisations?: number;
}

/** One systemic defect as it appears in the supplier letter. */
export interface SupplierLetterDefect {
  readonly domain: string;
  readonly ruleId: string;
  readonly affectedSites: readonly string[];
  /** Legal references harvested from the matching findings; may be empty. */
  readonly legalReferences: readonly string[];
}

/** Every label of the letter in one language. */
export interface SupplierLetterLabels {
  readonly heading: string;
  readonly intro: string;
  readonly closing: string;
  readonly dateLabel: string;
  readonly methodLabel: string;
  readonly reproductionLabel: string;
  readonly organisationsLabel: string;
  readonly sitesLabel: string;
  readonly defectsHeading: string;
  readonly ruleLabel: string;
  readonly affectedLabel: string;
  readonly legalLabel: string;
  readonly legalNone: string;
  readonly missing: string;
}

const LETTER_LABELS: Record<SupplierLetterLocale, SupplierLetterLabels> = {
  sv: {
    heading: 'Information om observerade brister i digital tillgänglighet',
    intro:
      'Följande förhållanden observerades på samtliga webbplatser som omfattades av mätningen. ' +
      'Uppgifterna beskriver resultatet av en automatisk mätning och utgör inte ett ställningstagande om överensstämmelse.',
    closing:
      'Denna information lämnas som en saklig redogörelse för mätningens resultat och som underlag för det fortsatta arbetet med webbplatsernas tillgänglighet.',
    dateLabel: 'Datum för mätningen',
    methodLabel: 'Metod',
    reproductionLabel: 'Reproduktion av mätningen',
    organisationsLabel: 'Antal berörda organisationer',
    sitesLabel: 'Antal webbplatser i undersökningen',
    defectsHeading: 'Observerade förhållanden',
    ruleLabel: 'Regel',
    affectedLabel: 'Berörda webbplatser',
    legalLabel: 'Rättslig hänvisning',
    legalNone: 'ingen hänvisning angiven för regeln i underlaget',
    missing: 'ej angiven i underlaget',
  },
  en: {
    heading: 'Information about observed deficiencies in digital accessibility',
    intro:
      'The following conditions were observed on every website included in the measurement. ' +
      'The information describes the result of an automated measurement and is not a statement about conformance.',
    closing:
      'This information is provided as a factual account of the measurement result and as material for the continuing work on the accessibility of the websites.',
    dateLabel: 'Date of measurement',
    methodLabel: 'Method',
    reproductionLabel: 'Reproduction of the measurement',
    organisationsLabel: 'Affected organisations',
    sitesLabel: 'Websites included in the measurement',
    defectsHeading: 'Observed conditions',
    ruleLabel: 'Rule',
    affectedLabel: 'Affected websites',
    legalLabel: 'Legal reference',
    legalNone: 'no reference given for the rule in the underlying material',
    missing: 'not stated in the underlying material',
  },
};

/** The structured content of a supplier letter, before text or HTML formatting. */
export interface SupplierLetterData {
  readonly locale: SupplierLetterLocale;
  readonly labels: SupplierLetterLabels;
  readonly siteCount: number;
  readonly measuredAt: string;
  readonly method: string;
  readonly reproduction: string;
  readonly affectedOrganisations?: number;
  readonly defects: readonly SupplierLetterDefect[];
}

/**
 * Collect the supplier-letter content from a report's systemic defects.
 *
 * Legal references are harvested from the findings that match each systemic
 * rule on its affected sites (criterion, WCAG mapping, regulatory mapping) —
 * a rule the underlying findings attach no reference to is reported as having
 * none, never with an invented one. Divergences are not defects repeated on
 * every site and never become letter items.
 *
 * @param report - the multi-domain report to take systemic defects from
 * @param options - letter language and measurement metadata
 * @returns the structured letter, or null when nothing is systemic
 */
export function collectSupplierLetterData(
  report: MultiDomainReport,
  options: SupplierLetterOptions = {},
): SupplierLetterData | null {
  if (report.crossSite.systemic.length === 0) return null;

  const locale = options.locale ?? 'sv';
  const labels = LETTER_LABELS[locale];
  const domains = report.domains.join(', ');
  const defects: SupplierLetterDefect[] = report.crossSite.systemic.map((issue) => ({
    domain: issue.domain,
    ruleId: issue.ruleId,
    affectedSites: [...issue.affectedSites],
    legalReferences: legalReferencesFor(report, issue.domain, issue.ruleId, issue.affectedSites),
  }));

  return {
    locale,
    labels,
    siteCount: report.sites.length,
    measuredAt: options.measuredAt ?? labels.missing,
    method:
      options.method ??
      (locale === 'sv'
        ? `Automatisk flerdomänskanning med Ariada (${domains})`
        : `Automated multi-domain scan with Ariada (${domains})`),
    reproduction: options.reproduction ?? labels.missing,
    ...(options.affectedOrganisations !== undefined
      ? { affectedOrganisations: options.affectedOrganisations }
      : {}),
    defects,
  };
}

/**
 * Build the ready-to-send supplier letter (B1.2) as plain text: the systemic
 * platform defects with a legal reference each, the number of affected
 * organisations when the caller states it, the sites, the date, the method
 * and how to reproduce the measurement. The tone states the measurement
 * result without accusations or demands.
 *
 * @param report - the multi-domain report to take systemic defects from
 * @param options - letter language and measurement metadata
 * @returns the letter text, or null when nothing is systemic
 */
export function buildSupplierLetter(
  report: MultiDomainReport,
  options: SupplierLetterOptions = {},
): string | null {
  const data = collectSupplierLetterData(report, options);
  if (!data) return null;
  const { labels } = data;

  const lines: string[] = [
    labels.heading,
    '',
    labels.intro,
    '',
    `${labels.dateLabel}: ${data.measuredAt}`,
    `${labels.methodLabel}: ${data.method}`,
    `${labels.reproductionLabel}: ${data.reproduction}`,
  ];
  if (data.affectedOrganisations !== undefined) {
    lines.push(`${labels.organisationsLabel}: ${data.affectedOrganisations}`);
  }
  lines.push(`${labels.sitesLabel}: ${data.siteCount}`);
  lines.push('');
  lines.push(`${labels.defectsHeading}:`);
  for (const [index, defect] of data.defects.entries()) {
    lines.push('');
    lines.push(`${index + 1}. ${labels.ruleLabel}: ${defect.domain}/${defect.ruleId}`);
    lines.push(
      `   ${labels.affectedLabel} (${defect.affectedSites.length}): ${defect.affectedSites.join(', ')}`,
    );
    lines.push(
      `   ${labels.legalLabel}: ${defect.legalReferences.length > 0 ? defect.legalReferences.join('; ') : labels.legalNone}`,
    );
  }
  lines.push('');
  lines.push(labels.closing);
  return lines.join('\n');
}

/**
 * Legal references attached to one rule's findings on its affected sites,
 * de-duplicated in first-seen order.
 *
 * @param report - the report whose grid holds the findings
 * @param domain - the domain of the systemic issue
 * @param ruleId - the rule of the systemic issue
 * @param affectedSites - the sites the issue was decided against on
 * @returns references such as `WCAG 1.1.1` or `EN 301 549 9.1.1.1`
 */
function legalReferencesFor(
  report: MultiDomainReport,
  domain: string,
  ruleId: string,
  affectedSites: readonly string[],
): string[] {
  const seen = new Set<string>();
  const refs: string[] = [];
  const add = (ref: string): void => {
    if (!seen.has(ref)) {
      seen.add(ref);
      refs.push(ref);
    }
  };
  for (const site of affectedSites) {
    for (const finding of report.grid[site]?.[domain] ?? []) {
      if (finding.ruleId !== ruleId || finding.needsReview === true) continue;
      if (finding.criterion) add(wcagReference(finding.criterion));
      for (const code of finding.wcagMapping ?? []) add(wcagReference(code));
      for (const ref of finding.regulatoryMapping ?? []) add(`${ref.framework} ${ref.code}`);
    }
  }
  return refs;
}

/**
 * Format one WCAG reference; a criterion already carrying its framework
 * prefix (`WCAG 2.2 §1.4.3 …`) is kept as it stands.
 *
 * @param code - the criterion or mapping code
 * @returns the reference with its framework named once
 */
function wcagReference(code: string): string {
  return /^WCAG\b/i.test(code) ? code : `WCAG ${code}`;
}
