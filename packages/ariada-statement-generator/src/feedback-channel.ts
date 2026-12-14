// SPDX-License-Identifier: EUPL-1.2
/**
 * B9.1 — passive feedback-channel check over an existing statement artifact.
 *
 * Reads a generated statement (or any statement-shaped HTML/MDX string) and
 * reports whether it states a usable electronic feedback channel: a valid
 * e-mail address, a feedback-form URL, both, or — flagged separately — a
 * telephone number only.
 *
 * Nothing is sent and nothing is fetched. The check inspects the artifact
 * text only, so it can say what the statement *declares*, never whether the
 * channel answers; reachability probing would be an active check and is out
 * of scope by design (INDEX.md rule 2: passive observation only).
 *
 * Only the feedback section counts. A link in the scope line or in the
 * enforcement section is not a way to report an accessibility problem to
 * the site owner, so those URLs never satisfy the check. Empty placeholders
 * (`mailto:` with no address, `href=""`, `href="#"`) do not count either.
 */

/** What one statement artifact states about its feedback channel. */
export interface FeedbackChannelCheck {
  /** A valid electronic channel (e-mail or form URL) is stated. */
  present: boolean;
  /** A valid e-mail address is stated in the feedback section. */
  hasEmail: boolean;
  /** A feedback-form URL is stated in the feedback section. */
  hasFormUrl: boolean;
  /** No electronic channel, but a telephone number is offered instead. */
  phoneOnly: boolean;
  /** E-mail addresses stated in the feedback section. */
  emails: readonly string[];
  /** Form URLs stated in the feedback section. */
  formUrls: readonly string[];
  /** Telephone numbers stated in the feedback section. */
  phones: readonly string[];
  /** The enforcement section states a link to the supervisory authority. */
  enforcementLinkPresent: boolean;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /https?:\/\/[^\s"'<>)`\]]+/g;
const TEL_HREF_RE = /href\s*=\s*["']tel:([^"']+)["']/gi;
const PHONE_TEXT_RE = /(?:\+?\d[\d\s().-]{6,}\d)/g;

/**
 * The feedback section of a statement body, if the artifact marks one.
 *
 * HTML statements carry `id="feedback"` on the heading (see generate.ts);
 * the section runs until its closing tag. MDX statements carry a feedback
 * heading; the block runs until the next `## ` heading. When neither is
 * present the artifact has no recognisable feedback section and the caller
 * falls back to labelled channels only — a bare scope or enforcement URL
 * must never be mistaken for a way to reach the site owner.
 */
function feedbackSection(body: string): string | undefined {
  const marker = body.search(/id\s*=\s*["']feedback["']/i);
  if (marker >= 0) {
    const rest = body.slice(marker);
    const endMatch = /<\/section\s*>/i.exec(rest);
    return endMatch ? rest.slice(0, endMatch.index) : rest;
  }
  // MDX: the feedback block runs from its heading to the next `## ` heading.
  const mdxMarker = body.search(/^##\s+.*(?:feedback|synpunkter|tilbakemelding|palaute)/im);
  if (mdxMarker >= 0) {
    const rest = body.slice(mdxMarker);
    const nextHeading = rest.slice(2).search(/^##\s+/m);
    return nextHeading >= 0 ? rest.slice(0, nextHeading + 2) : rest;
  }
  return undefined;
}

const FORM_LABEL_RE =
  /(?:contact\s*form|feedback\s*(?:form|url|page|link)?|kontaktformulär|synpunktsformulär|tilbakemeldingsskjema|palautelomake)/i;

/**
 * Form URLs that a label in unsectioned text explicitly presents as the
 * feedback form — the URL on the same line (MDX) or in the same list item
 * (HTML) as the label.
 *
 * @param text - the whole artifact text
 * @returns valid form URLs named by a feedback label
 */
function extractLabelledFormUrls(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const chunk of text.split(/\n|<\/li\s*>|<\/p\s*>/i)) {
    if (!FORM_LABEL_RE.test(chunk)) continue;
    for (const url of extractUrls(chunk)) {
      if (!seen.has(url)) {
        seen.add(url);
        found.push(url);
      }
    }
  }
  return found;
}

/**
 * The enforcement section, for the separate supervisory-link verdict.
 *
 * @param body - the full statement body
 * @returns the enforcement section text, or an empty string when absent
 */
function enforcementSection(body: string): string {
  const marker = body.search(/id\s*=\s*["']enforcement["']/i);
  if (marker >= 0) {
    const rest = body.slice(marker);
    const endMatch = /<\/section\s*>/i.exec(rest);
    return endMatch ? rest.slice(0, endMatch.index) : rest;
  }
  return '';
}

/**
 * URL candidates from href attributes and bare/autolinked URLs, minus
 * placeholders: empty, fragment-only, and template leftovers never count.
 *
 * @param text - the section text to mine
 * @returns valid http(s) URLs in first-seen order
 */
function extractUrls(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(URL_RE)) {
    const url = (match[0] ?? '').replace(/[.,;:]+$/, '');
    if (!isUsableUrl(url) || seen.has(url)) continue;
    seen.add(url);
    found.push(url);
  }
  return found;
}

/**
 * Whether a candidate URL is a usable absolute http(s) link.
 *
 * @param url - the candidate
 * @returns true for a parseable http(s) URL with a host
 */
function isUsableUrl(url: string): boolean {
  if (!url || url === '#' || url.includes('${') || /\s/.test(url)) return false;
  try {
    const parsed = new URL(url);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * E-mail addresses stated in the section, from mailto: links and bare
 * addresses alike. An empty mailto contributes nothing.
 *
 * @param text - the section text to mine
 * @returns valid-looking addresses in first-seen order
 */
function extractEmails(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const href of text.matchAll(/href\s*=\s*["']mailto:([^"']*)["']/gi)) {
    const address = (href[1] ?? '').split('?')[0]?.trim() ?? '';
    if (address && !seen.has(address)) {
      seen.add(address);
      found.push(address);
    }
  }
  for (const match of text.matchAll(EMAIL_RE)) {
    const address = match[0];
    if (!seen.has(address)) {
      seen.add(address);
      found.push(address);
    }
  }
  return found.filter((address) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address));
}

/**
 * Telephone numbers stated in the section: tel: links first, then bare
 * numbers in the text (a bare number must not be a date or a version —
 * the digit-run shape keeps those out).
 *
 * @param text - the section text to mine
 * @returns the numbers as written, de-duplicated
 */
function extractPhones(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const add = (value: string): void => {
    const trimmed = value.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      found.push(trimmed);
    }
  };
  for (const match of text.matchAll(TEL_HREF_RE)) add(match[1] ?? '');
  if (found.length === 0) {
    // Strip tags so a number split across markup still reads as written text.
    const textOnly = text.replace(/<[^>]+>/g, ' ');
    for (const match of textOnly.matchAll(PHONE_TEXT_RE)) {
      const candidate = match[0] ?? '';
      const digits = candidate.replace(/\D/g, '');
      if (digits.length >= 7) add(candidate.trim());
    }
  }
  return found;
}

/**
 * Inspect a statement artifact for a feedback channel — passively.
 *
 * @param statement - a generated statement or its body string
 * @returns the verdict: which channels the artifact states, whether a
 *   telephone number is the only offer, and whether the enforcement
 *   section links to the supervisory authority
 */
export function checkFeedbackChannel(
  statement: string | { body: string },
): FeedbackChannelCheck {
  const body = typeof statement === 'string' ? statement : statement.body;
  const section = feedbackSection(body);
  // With a marked feedback section, channels are read inside it. Without
  // one, only an e-mail address anywhere (still a channel addressed to the
  // owner) or a URL a feedback label names (never a scope/enforcement URL).
  const emails = extractEmails(section ?? body);
  const formUrls = section ? extractUrls(section) : extractLabelledFormUrls(body);
  const phones = extractPhones(section ?? '');
  const hasEmail = emails.length > 0;
  const hasFormUrl = formUrls.length > 0;
  const present = hasEmail || hasFormUrl;

  return {
    present,
    hasEmail,
    hasFormUrl,
    phoneOnly: !present && phones.length > 0,
    emails,
    formUrls,
    phones,
    enforcementLinkPresent: isUsableUrl(extractUrls(enforcementSection(body))[0] ?? ''),
  };
}
