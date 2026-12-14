// SPDX-License-Identifier: EUPL-1.2
/**
 * B2.4 — Swedish DOS-lagen accessibility-statement draft actually renders.
 *
 * Criteria (USER_STORIES_2026-08-01.md, B2.4):
 *   1. all mandatory elements: conformance status, the list of what is not
 *      met with justification, the feedback channel, a link to the
 *      supervisory authority's complaint route;
 *   2. marked as a draft requiring review by a person;
 *   3. Swedish, in a format that can be pasted onto the site;
 *   4. dated, with the duty to review stated.
 *
 * The Swedish strings live in i18n.ts (DOS-lagen / DIGG phrasing). This test
 * proves they render with every supplied field filled — no placeholders, no
 * empty links, nothing silently dropped (the organisation field included).
 */
import type { ReportMeta, Violation } from '@ariada-org/evidence-emitter';
import { describe, expect, it } from 'vitest';

import { defaultLocaleFor, generateStatement } from './generate.js';

const meta: ReportMeta = {
  productName: 'Examplekommunens webbplats',
  productVersion: '1.0.0',
  evaluator: 'Agonist Development AB',
  evaluatorContact: 'a11y@examplekommun.se',
  evaluationDate: '2026-12-11',
  scope: 'https://www.examplekommun.se',
  methodology: 'Automatisk kontroll följd av manuell granskning',
};

const violations: Violation[] = [
  {
    id: 'image-alt',
    description: 'Bilder utan textalternativ',
    help: 'Lägg till ett textalternativ som beskriver bildens information',
    impact: 'serious',
    wcag: ['1.1.1'],
    en301549: ['9.1.1.1'],
    nodeCount: 4,
  },
];

const draftOptions = {
  locale: 'sv' as const,
  jurisdiction: 'SE' as const,
  authorityEmail: 'tillganglighet@examplekommun.se',
  // Deliberately not a substring of meta.productName: the organisation field
  // must be rendered in its own right, not pass by substring accident.
  organisation: 'Samhällsbyggnadsförvaltningen',
  feedbackUrl: 'https://www.examplekommun.se/synpunkter',
  lastRevised: '2026-12-11',
  draft: true,
};

describe('B2.4 Swedish DOS-lagen statement draft', () => {
  it('uses Swedish as the SE default locale', () => {
    expect(defaultLocaleFor('SE')).toBe('sv');
  });

  it('renders a complete Swedish HTML statement with every field filled', () => {
    const out = generateStatement(violations, meta, draftOptions);
    expect(out.format).toBe('html');
    expect(out.body).toContain('lang="sv"');
    expect(out.body).toContain('Tillgänglighetsredogörelse');

    // Criterion 1 — conformance status (serious violations → not conformant).
    expect(out.body).toContain('inte förenlig med WCAG 2.2 nivå AA');

    // Criterion 1 — what is not met, with justification and legal reference.
    expect(out.body).toContain('Innehåll som inte är tillgängligt');
    expect(out.body).toContain('Bilder utan textalternativ');
    expect(out.body).toContain('textalternativ som beskriver bildens information');
    expect(out.body).toContain('WCAG 1.1.1');
    expect(out.body).toContain('EN 301 549 9.1.1.1');

    // Criterion 1 — feedback channel, filled values.
    expect(out.body).toContain('Synpunkter och kontakt');
    expect(out.body).toContain('mailto:tillganglighet@examplekommun.se');
    expect(out.body).toContain('href="https://www.examplekommun.se/synpunkter"');

    // Criterion 1 — supervisory authority (DIGG) complaint route for SE.
    expect(out.body).toContain('Myndigheten för digital förvaltning (DIGG)');
    expect(out.body).toContain('anmäla det till DIGG');
    expect(out.body).toContain('https://www.digg.se/');

    // Criterion 3/4 — filled metadata: organisation, product, dates, scope,
    // methodology. None may be dropped or left as a placeholder.
    expect(out.body).toContain('Samhällsbyggnadsförvaltningen');
    expect(out.body).toContain('Examplekommunens webbplats');
    expect(out.body).toContain('<time datetime="2026-12-11">2026-12-11</time>');
    expect(out.body).toContain('https://www.examplekommun.se');
    expect(out.body).toContain('Automatisk kontroll följd av manuell granskning');
    expect(out.body).not.toMatch(/\$\{|\bundefined\b|\bNaN\b|\[object|\bTODO\b|lorem/i);
    expect(out.body).not.toContain('href=""');
    expect(out.body).not.toMatch(/mailto:\s*"/);
  });

  it('is marked as a draft requiring review by a person (criterion 2)', () => {
    const out = generateStatement(violations, meta, draftOptions);
    expect(out.body).toMatch(/utkast/i);
    expect(out.body).toMatch(/utkast[\s\S]{0,160}människa/i);
  });

  it('states the duty to review and update the statement (criterion 4)', () => {
    const out = generateStatement(violations, meta, draftOptions);
    expect(out.body).toContain('ska granskas');
    expect(out.body).toContain('uppdateras');
  });

  it('renders the same Swedish draft in the paste-able MDX format (criterion 3)', () => {
    const out = generateStatement(violations, meta, { ...draftOptions, format: 'mdx' });
    expect(out.format).toBe('mdx');
    expect(out.body).toContain('<div lang="sv">');
    expect(out.body).toContain('# Tillgänglighetsredogörelse');
    expect(out.body).toContain('## Synpunkter och kontakt');
    expect(out.body).toContain('tillganglighet@examplekommun.se');
    expect(out.body).toContain('https://www.examplekommun.se/synpunkter');
    expect(out.body).toContain('Samhällsbyggnadsförvaltningen');
    expect(out.body).toMatch(/utkast/i);
    expect(out.body).not.toMatch(/\$\{|\bundefined\b|\bNaN\b|\[object/i);
  });

  it('omits the draft marking for a statement declared final', () => {
    const out = generateStatement(violations, meta, { ...draftOptions, draft: false });
    expect(out.body.toLowerCase()).not.toContain('utkast');
    // The review duty stays: it binds the published statement, not the draft.
    expect(out.body).toContain('ska granskas');
  });
});
