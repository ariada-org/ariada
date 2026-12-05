// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Small pure helpers for who may talk to the background worker and which site
// the extension asks permission for. Kept apart from the entrypoints so they
// can be tested without a browser.

/** Only the extension's own pages (the side panel) may ask for a capture; never a web page, content script or another extension. */
export function isTrustedSender(
  sender: { id?: string; url?: string } | undefined,
  ownId: string,
): boolean {
  return (
    !!sender &&
    sender.id === ownId &&
    typeof sender.url === 'string' &&
    sender.url.startsWith(`chrome-extension://${ownId}/`)
  );
}

/** The host-permission pattern for the one site being scanned, or null when the address is hidden or not http(s). */
export function originPatternFor(url: string | undefined): string[] | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? [`${u.origin}/*`] : null;
  } catch {
    return null;
  }
}
