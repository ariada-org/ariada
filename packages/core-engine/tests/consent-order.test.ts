// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// The privacy and sustainability domains judge what a visitor receives BEFORE
// agreeing to anything. A capture hands them the pre-consent cookies and
// network log (see core-playwright/src/consent.ts); these tests pin what the
// domains do with that data, and that the carbon rating is not harsher than the
// Sustainable Web Design thresholds say.
import { describe, expect, it } from 'vitest';

import type { PropertySnapshot } from '../src/domain-contract.js';
import { privacyDomain } from '../src/domains/privacy.js';
import { sustainabilityDomain } from '../src/domains/sustainability.js';
import { createSharedWalker } from '../src/shared-walker.js';

const BANNER_HTML = '<html lang="en"><body><div id="cookie-banner">We use cookies. Accept</div></body></html>';
const PAGE = 'https://shop.example/';

function snap(overrides: Partial<PropertySnapshot>): PropertySnapshot {
  return {
    scanId: 't',
    url: PAGE,
    timestamp: 0,
    html: BANNER_HTML,
    headers: {},
    cookies: [],
    networkResources: [],
    axTree: [],
    domOutline: [],
    perfMetrics: {},
    timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
    ...overrides,
  };
}

async function privacyIds(s: PropertySnapshot): Promise<string[]> {
  const w = await createSharedWalker({ snapshot: s, domains: [privacyDomain] });
  return privacyDomain.evaluate(w.features).map((f) => f.ruleId);
}

async function sustain(s: PropertySnapshot) {
  const w = await createSharedWalker({ snapshot: s, domains: [sustainabilityDomain] });
  return sustainabilityDomain.evaluate(w.features);
}

const own = { url: PAGE, status: 200, mimeType: 'text/html' };
const preResources = [
  { ...own, size: 20_000 },
  { url: 'https://shop.example/app.js', status: 200, size: 34_000 },
];
const trackers = [
  { url: 'https://www.googletagmanager.com/gtag/js?id=G-1', status: 200, size: 558_000 },
  { url: 'https://www.clarity.ms/tag/x', status: 200, size: 6_000 },
];

describe('privacy: pre-consent data only', () => {
  it('a capture with no cookies and no trackers before consent raises no cbf finding', async () => {
    const ids = await privacyIds(snap({ networkResources: preResources, cookies: [] }));
    expect(ids).not.toContain('privacy-cbf-cookie');
    expect(ids).not.toContain('privacy-cbf-request');
  });

  it('a page that fires trackers and sets a cookie before consent is flagged', async () => {
    const ids = await privacyIds(
      snap({
        networkResources: [...preResources, ...trackers],
        cookies: [{ name: '_ga', value: '1' }],
      }),
    );
    expect(ids).toContain('privacy-cbf-cookie');
    expect(ids).toContain('privacy-cbf-request');
  });

  it('no consent UI and trackers firing is a true finding, banner text or not', async () => {
    const ids = await privacyIds(
      snap({ html: '<html><body>hi</body></html>', networkResources: trackers, cookies: [] }),
    );
    expect(ids).toContain('privacy-cbf-request');
  });

  it('the banner is looked for in the pre-consent HTML when the capture clicked it away', async () => {
    const ids = await privacyIds(
      snap({
        html: '<html><body>hi</body></html>',
        preConsentHtml: BANNER_HTML,
        cookies: [{ name: 'session', value: '1' }],
      }),
    );
    expect(ids).not.toContain('privacy-no-banner');
  });
});

describe('sustainability: weight and third parties from pre-consent data', () => {
  it('54 KB pre-consent: no third-party count, no weight, no carbon finding', async () => {
    const ids = (await sustain(snap({ networkResources: preResources }))).map((f) => f.ruleId);
    expect(ids).not.toContain('wsg-third-party-count');
    expect(ids).not.toContain('wsg-page-weight');
    expect(ids).not.toContain('wsg-carbon-rating');
  });

  it('the same page measured after analytics were accepted would be flagged (why the order matters)', async () => {
    const ids = (
      await sustain(snap({ networkResources: [...preResources, ...trackers, ...trackers, ...trackers, ...trackers, ...trackers, ...trackers] }))
    ).map((f) => f.ruleId);
    expect(ids).toContain('wsg-third-party-count');
    expect(ids).toContain('wsg-page-weight');
  });

  it('carbon rating: a 48 KB page is not graded D-F (guards the reported grade-F-over-48-KB claim)', async () => {
    const ids = (
      await sustain(snap({ networkResources: [{ ...own, size: 48_000 }] }))
    ).map((f) => f.ruleId);
    expect(ids).not.toContain('wsg-carbon-rating');
  });
});
