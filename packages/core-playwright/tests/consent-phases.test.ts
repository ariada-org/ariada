// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import type { UnifiedSnapshot } from '@ariada-org/core-engine';
import { describe, expect, it } from 'vitest';

import { applyPreConsent, summarizeResources, type PreConsentState } from '../src/consent.js';

const PAGE = 'https://shop.example/';

const preResources = [
  { url: 'https://shop.example/', status: 200, mimeType: 'text/html', size: 20_000 },
  { url: 'https://shop.example/app.js', status: 200, mimeType: 'text/javascript', size: 34_000 },
];
const postResources = [
  ...preResources,
  { url: 'https://www.googletagmanager.com/gtag/js?id=G-1', status: 200, size: 558_000 },
  { url: 'https://www.clarity.ms/tag/x', status: 200, size: 6_000 },
];

function postConsentSnapshot(): UnifiedSnapshot {
  return {
    scanId: 's',
    url: PAGE,
    timestamp: 0,
    axTree: [],
    domOutline: [],
    perfMetrics: {},
    networkResources: postResources,
    timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
    cookies: [{ name: '_ga', value: '1' }],
    html: '<html>after</html>',
  };
}

const pre: PreConsentState = {
  cookies: [],
  resources: preResources,
  html: '<html><div id="cookie-banner">Accept</div></html>',
};

describe('summarizeResources', () => {
  it('counts bytes, requests and third-party origins', () => {
    const s = summarizeResources(postResources, PAGE);
    expect(s.requestCount).toBe(4);
    expect(s.transferredBytes).toBe(618_000);
    expect(s.thirdPartyOrigins).toEqual(['www.clarity.ms', 'www.googletagmanager.com']);
  });
});

describe('applyPreConsent', () => {
  it('feeds the rules the pre-consent network log and cookies, not the post-consent ones', () => {
    const snap = postConsentSnapshot();
    applyPreConsent(snap, pre, { uiFound: true, clicked: true, selector: 'button' }, postResources, [
      { name: '_ga', value: '1' },
    ]);
    expect(snap.cookies).toEqual([]);
    expect(snap.networkResources).toEqual(preResources);
    const weight = summarizeResources(snap.networkResources, PAGE);
    expect(weight.transferredBytes).toBe(54_000);
    expect(weight.thirdPartyOrigins).toEqual([]);
  });

  it('keeps the banner HTML and records post-consent weight as information', () => {
    const snap = postConsentSnapshot();
    applyPreConsent(snap, pre, { uiFound: true, clicked: true, selector: 'button' }, postResources, [
      { name: '_ga', value: '1' },
    ]);
    expect(snap.preConsentHtml).toContain('cookie-banner');
    expect(snap.consent).toMatchObject({
      uiFound: true,
      clicked: true,
      postConsent: { cookieCount: 1, requestCount: 4, transferredBytes: 618_000 },
    });
  });

  it('records that no consent UI was found, without post-consent data', () => {
    const snap = postConsentSnapshot();
    applyPreConsent(snap, pre, { uiFound: false, clicked: false }, preResources, []);
    expect(snap.consent).toEqual({ uiFound: false, clicked: false });
    expect(snap.preConsentHtml).toBeUndefined();
  });
});
