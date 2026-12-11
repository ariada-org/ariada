// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import type { ConsentCapture, UnifiedSnapshot } from '@ariada-org/core-engine';
import type { Page } from 'playwright';

/**
 * Two-phase capture around a cookie-consent overlay.
 *
 * PRE-consent: the page has loaded and settled, nobody has clicked anything.
 * Cookies, the network log and the transferred bytes taken here are what a
 * visitor who has not agreed to anything receives; the privacy, sustainability
 * and security domains read them.
 *
 * CONSENT: the accept control is clicked so the accessibility snapshot sees the
 * content behind a consent wall. Whatever loads because of that click is not
 * what the visitor got by default, so it never reaches the rules that judge
 * "before consent" or page weight.
 */

// Consent-overlay accept buttons for English and the Nordic languages
// (Finnish, Swedish, Norwegian, Danish). Best-effort: a missing or
// unclickable button is ignored.
export const CONSENT_ACCEPT_SELECTORS = [
  '#onetrust-accept-btn-handler',
  'button:has-text("Godkänn alla")',
  'button:has-text("Tillåt alla")',
  'button:has-text("Acceptera alla")',
  'button:has-text("Godkänn")',
  'button:has-text("Accept all")',
  'button:has-text("Accept All")',
  'button:has-text("Accept")',
  'button[aria-label*="accept" i]',
];

type Resources = UnifiedSnapshot['networkResources'];
type Cookies = NonNullable<UnifiedSnapshot['cookies']>;

/** State of the page at the moment just before any consent gesture. */
export interface PreConsentState {
  cookies: Cookies;
  resources: Resources;
  html: string;
}

/** Wait for the page to go quiet; never throws. */
export async function settleNetwork(page: Page, timeoutMs: number): Promise<void> {
  await page
    .waitForLoadState('networkidle', { timeout: Math.min(timeoutMs, 10_000) })
    .catch(() => undefined);
  await page.waitForTimeout(1200);
}

/** Cookies visible to the page's browser context, in snapshot shape. */
export async function readCookies(page: Page): Promise<Cookies> {
  try {
    const raw = await page.context().cookies();
    return raw.map((c) => ({
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path,
      expires: c.expires,
      httpOnly: c.httpOnly,
      secure: c.secure,
      ...(c.sameSite ? { sameSite: c.sameSite } : {}),
    }));
  } catch {
    return [];
  }
}

/**
 * Freeze the pre-consent state. `resources` is copied: the network collector
 * keeps appending to its own array while the consent phase runs.
 */
export async function capturePreConsent(
  page: Page,
  currentResources: () => Resources,
): Promise<PreConsentState> {
  const html = await page.content().catch(() => '');
  return {
    cookies: await readCookies(page),
    resources: currentResources().map((r) => ({ ...r })),
    html,
  };
}

/**
 * Click a visible consent accept control, if there is one, and let the page
 * settle. Best-effort: never throws.
 */
export async function acceptConsent(
  page: Page,
): Promise<{ uiFound: boolean; clicked: boolean; selector?: string }> {
  for (const selector of CONSENT_ACCEPT_SELECTORS) {
    const button = page.locator(selector).first();
    const visible = await button.isVisible({ timeout: 400 }).catch(() => false);
    if (!visible) continue;
    const clicked = await button
      .click({ timeout: 1500 })
      .then(() => true)
      .catch(() => false);
    if (clicked) {
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => undefined);
      await page.waitForTimeout(1200);
    }
    return { uiFound: true, clicked, selector };
  }
  return { uiFound: false, clicked: false };
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

/** Bytes, request count and third-party origins of a resource list. */
export function summarizeResources(
  resources: Resources,
  pageUrl: string,
): { requestCount: number; transferredBytes: number; thirdPartyOrigins: string[] } {
  const pageHost = hostOf(pageUrl);
  const origins = new Set<string>();
  let bytes = 0;
  for (const r of resources) {
    bytes += r.size ?? 0;
    const host = hostOf(r.url);
    if (host && host !== pageHost) origins.add(host);
  }
  return {
    requestCount: resources.length,
    transferredBytes: bytes,
    thirdPartyOrigins: [...origins].sort((a, b) => a.localeCompare(b)),
  };
}

/**
 * Put the pre-consent state onto a snapshot whose DOM was captured after the
 * consent phase: cookies and network log are replaced by the pre-consent ones,
 * and the consent outcome (with post-consent weight, for information) is
 * recorded.
 */
export function applyPreConsent(
  snapshot: UnifiedSnapshot,
  pre: PreConsentState,
  outcome: { uiFound: boolean; clicked: boolean; selector?: string },
  postResources: Resources,
  postCookies: Cookies,
): void {
  snapshot.networkResources = pre.resources;
  snapshot.cookies = pre.cookies;
  const consent: ConsentCapture = {
    uiFound: outcome.uiFound,
    clicked: outcome.clicked,
    ...(outcome.selector !== undefined ? { selector: outcome.selector } : {}),
  };
  if (outcome.clicked) {
    snapshot.preConsentHtml = pre.html;
    const post = summarizeResources(postResources, snapshot.url);
    consent.postConsent = { cookieCount: postCookies.length, ...post };
  }
  snapshot.consent = consent;
}
