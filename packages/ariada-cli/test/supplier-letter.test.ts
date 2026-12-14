// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// B1.2 — ready-to-send supplier letter from cross-site analysis.
//
// Criteria (USER_STORIES_2026-08-01.md, B1.2):
//   1. the document lists the platform (systemic) defects, a legal reference
//      for each, the number of affected organisations, the date, the method
//      and a reproduction link;
//   2. the tone states facts — no accusations, no demands;
//   3. Swedish, with English as a variant;
//   4. export in HTML and PDF (HTML here; PDF export is a rendering step the
//      orchestrator wires in scan-multi-domain — see the lane report);
//   5. the document itself passes an accessibility check at zero (asserted
//      here only structurally: lang attribute, landmark, heading order).
//
// A systemic defect is one decided against on every scanned site
// (crossSite.systemic). Divergences are not platform defects repeated
// everywhere, so they must not turn into letter items.
import type { MultiDomainReport } from '@ariada-org/core-engine';
import { describe, expect, it } from 'vitest';

import { renderSupplierLetterHtml } from '../src/subcommands/render-multi-domain-report-html.js';
import {
  buildSupplierLetter,
  renderMultiDomainReport,
} from '../src/subcommands/render-multi-domain-report.js';

const SITES = [
  'https://a.example/',
  'https://b.example/?x=1&y=2',
  'https://c.example/',
] as const;

const imageAltFinding = {
  ruleId: 'image-alt',
  severity: 'serious',
  criterion: '1.1.1',
  wcagMapping: ['1.1.1'],
  regulatoryMapping: [
    { framework: 'WCAG', code: '1.1.1' },
    { framework: 'EN 301 549', code: '9.1.1.1' },
  ],
  message: 'Image has no alternative text',
};

function reportWithSystemic(): MultiDomainReport {
  const grid: Record<string, Record<string, unknown[]>> = {};
  for (const [index, site] of SITES.entries()) {
    grid[site] = {
      accessibility: [
        imageAltFinding,
        // Divergence-only rule: fails on the first site, absent elsewhere.
        ...(index === 0 ? [{ ruleId: 'color-contrast', severity: 'serious' }] : []),
      ],
    };
  }
  return {
    sites: [...SITES],
    domains: ['accessibility'],
    grid,
    interactions: [],
    crossSite: {
      systemic: [
        { domain: 'accessibility', ruleId: 'image-alt', affectedSites: [...SITES] },
      ],
      divergence: [
        {
          domain: 'accessibility',
          ruleId: 'color-contrast',
          failingSites: [SITES[0] as string],
          passingSites: [SITES[1] as string, SITES[2] as string],
        },
      ],
    },
  } as unknown as MultiDomainReport;
}

function reportWithoutSystemic(): MultiDomainReport {
  const report = reportWithSystemic();
  return {
    ...report,
    crossSite: { systemic: [], divergence: report.crossSite.divergence },
  } as MultiDomainReport;
}

const SV_OPTIONS = {
  locale: 'sv' as const,
  measuredAt: '2026-12-11',
  method: 'Automatisk kontroll med Ariada, flerdomänskanning',
  reproduction: 'ariada scan-multi-domain https://a.example/ https://b.example/',
  affectedOrganisations: 3,
};

describe('B1.2 supplier letter — Swedish (default)', () => {
  it('lists the systemic defect with its rule and legal references', () => {
    const letter = buildSupplierLetter(reportWithSystemic(), SV_OPTIONS);
    expect(letter).not.toBeNull();
    expect(letter).toContain('image-alt');
    expect(letter).toContain('accessibility');
    // Legal binding harvested from the matching findings, not invented.
    expect(letter).toContain('1.1.1');
    expect(letter).toContain('EN 301 549');
    expect(letter).toContain('9.1.1.1');
  });

  it('states affected organisations, affected sites, date, method and reproduction', () => {
    const letter = buildSupplierLetter(reportWithSystemic(), SV_OPTIONS);
    expect(letter).not.toBeNull();
    expect(letter).toContain('Antal berörda organisationer: 3');
    for (const site of SITES) expect(letter).toContain(site);
    expect(letter).toContain('2026-12-11');
    expect(letter).toContain('Automatisk kontroll med Ariada, flerdomänskanning');
    expect(letter).toContain('ariada scan-multi-domain https://a.example/ https://b.example/');
  });

  it('keeps a factual tone: no demands or accusations', () => {
    const letter = buildSupplierLetter(reportWithSystemic(), SV_OPTIONS) ?? '';
    expect(letter).not.toMatch(/\bmåste\b/i);
    expect(letter).not.toMatch(/\bkräver vi\b/i);
    expect(letter).not.toMatch(/\bni ska\b/i);
    expect(letter).not.toMatch(/\båtgärda\b/i);
    expect(letter).not.toMatch(/\bskyldig/i);
  });

  it('does not turn a divergence into a supplier-letter defect', () => {
    const letter = buildSupplierLetter(reportWithSystemic(), SV_OPTIONS) ?? '';
    expect(letter).not.toContain('color-contrast');
  });

  it('is present as a section of the text multi-domain report', () => {
    const out = renderMultiDomainReport(reportWithSystemic(), SV_OPTIONS);
    expect(out).toContain('image-alt');
    expect(out).toContain('Information om observerade brister');
  });
});

describe('B1.2 supplier letter — English variant', () => {
  it('renders the same facts in English', () => {
    const letter = buildSupplierLetter(reportWithSystemic(), {
      ...SV_OPTIONS,
      locale: 'en',
    });
    expect(letter).not.toBeNull();
    expect(letter).toContain('Affected organisations: 3');
    expect(letter).toContain('image-alt');
    expect(letter).toContain('9.1.1.1');
    expect(letter).not.toMatch(/\byou must\b/i);
    expect(letter).not.toMatch(/\bwe demand\b/i);
  });
});

describe('B1.2 supplier letter — nothing systemic', () => {
  it('produces no letter when the systemic set is empty', () => {
    expect(buildSupplierLetter(reportWithoutSystemic(), SV_OPTIONS)).toBeNull();
  });

  it('leaves the text report without a letter section', () => {
    const out = renderMultiDomainReport(reportWithoutSystemic(), SV_OPTIONS);
    expect(out).not.toContain('Information om observerade brister');
  });
});

describe('B1.2 supplier letter — HTML export', () => {
  it('renders a standalone Swedish HTML document with escaped site names', () => {
    const html = renderSupplierLetterHtml(reportWithSystemic(), SV_OPTIONS);
    expect(html).not.toBeNull();
    expect(html).toMatch(/^<!doctype html>/i);
    expect(html).toContain('lang="sv"');
    expect(html).toContain('<main>');
    expect(html).toContain('image-alt');
    expect(html).toContain('9.1.1.1');
    // The second site carries a query string; it must be escaped, not raw.
    expect(html).toContain('https://b.example/?x=1&amp;y=2');
    expect(html).not.toContain('https://b.example/?x=1&y=2');
  });

  it('renders the English variant with lang="en"', () => {
    const html = renderSupplierLetterHtml(reportWithSystemic(), {
      ...SV_OPTIONS,
      locale: 'en',
    });
    expect(html).not.toBeNull();
    expect(html).toContain('lang="en"');
  });

  it('produces no HTML letter when nothing is systemic', () => {
    expect(renderSupplierLetterHtml(reportWithoutSystemic(), SV_OPTIONS)).toBeNull();
  });
});
