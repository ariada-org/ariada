// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB)
// SPDX-License-Identifier: EUPL-1.2
//
// Three different outcomes used to arrive under one code. Asked to scan a
// loopback address, the published tool answered E_NAVIGATION_FAILED — but the
// address was refused by policy and no navigation was attempted. With no
// browser installed it answered the same code, for something that is again not
// a navigation failure.
//
// The cost is not the wrong word. A caller branching on the code cannot tell
// "install a browser" from "this will never work" from "try again", and only
// the last is worth retrying. A refusal retried is retried for ever.

import { describe, expect, it } from 'vitest';

import { scanFailureCode } from '../src/scan-failure-code.js';

describe('what the scanner failed at', () => {
  it('calls a refusal a refusal, not a navigation failure', () => {
    expect(scanFailureCode('Refused to scan URL (private_literal): http://127.0.0.1:8080/'))
      .toBe('E_URL_REFUSED');
  });

  it('calls a missing browser a launch problem, which is the one with a remedy', () => {
    expect(scanFailureCode('No browser to run the page in.\n\nIf Chrome is installed, use it'))
      .toBe('E_BROWSER_LAUNCH');
    expect(scanFailureCode("browserType.launch: Executable doesn't exist at /some/path"))
      .toBe('E_BROWSER_LAUNCH');
  });

  it('still calls a timeout a timeout', () => {
    expect(scanFailureCode('Navigation timeout of 30000 ms exceeded')).toBe('E_NAVIGATION_TIMEOUT');
    expect(scanFailureCode('page.goto: Timeout 15000ms exceeded')).toBe('E_NAVIGATION_TIMEOUT');
  });

  it('leaves everything else as a navigation failure', () => {
    expect(scanFailureCode('net::ERR_CONNECTION_REFUSED at http://example.test/'))
      .toBe('E_NAVIGATION_FAILED');
    expect(scanFailureCode('something nobody anticipated')).toBe('E_NAVIGATION_FAILED');
  });

  it('does not let a refusal that mentions time become a timeout', () => {
    // Order matters: the refusal is recognised before the word is looked for,
    // or a URL refused for a reason whose text happens to contain "timeout"
    // would be classified as retryable.
    expect(scanFailureCode('Refused to scan URL (timeout_host): http://a.test/'))
      .toBe('E_URL_REFUSED');
  });
});
