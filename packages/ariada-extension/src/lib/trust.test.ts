// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { describe, it, expect } from 'vitest';

import { isTrustedSender, originPatternFor } from './trust.js';

describe('isTrustedSender', () => {
  it('accepts the extension own page', () => {
    expect(isTrustedSender({ id: 'abc', url: 'chrome-extension://abc/sidepanel.html' }, 'abc')).toBe(true);
  });
  it('rejects another extension', () => {
    expect(isTrustedSender({ id: 'evil', url: 'chrome-extension://evil/x.html' }, 'abc')).toBe(false);
  });
  it('rejects a content script or page (has a tab)', () => {
    expect(isTrustedSender({ id: 'abc', url: 'https://example.com/' }, 'abc')).toBe(false);
  });
  it('rejects a missing sender', () => {
    expect(isTrustedSender(undefined, 'abc')).toBe(false);
  });
});

describe('originPatternFor', () => {
  it('narrows to the one origin', () => {
    expect(originPatternFor('https://www.nacka.se/a/b?c=1')).toEqual(['https://www.nacka.se/*']);
  });
  it('returns null when the address is hidden or not web', () => {
    expect(originPatternFor(undefined)).toBeNull();
    expect(originPatternFor('chrome://extensions')).toBeNull();
    expect(originPatternFor('not a url')).toBeNull();
  });
});
