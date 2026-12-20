// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from 'vitest';

import { defaultHtmlScanner, stripTags } from './scan.js';

describe('label text that contains markup', () => {
  it('does not carry attribute fragments into the reported text', async () => {
    // Ending a tag at the first `>` cuts inside a quoted attribute, leaving the
    // rest of the tag behind as if it were part of the label. A finding then
    // quotes nonsense back at the reader.
    //
    // The assertion has to look for what is actually left over, not for a guess
    // at it. An earlier version of this test asked whether `b">` appeared —
    // but the naive strip leaves `b" src="/i.png">`, so the quote is followed by
    // an attribute rather than by the bracket, and the test passed against the
    // very code it was written to catch. Asking whether any attribute syntax
    // survived cannot miss it the same way.
    const html =
      '<label for="x"><img alt="a > b" src="/i.png">Accept terms</label><input id="x">';
    const { findings } = await defaultHtmlScanner({ filePath: 'demo.html', html });
    const reported = JSON.stringify(findings);
    expect(reported).not.toMatch(/src\s*=/);
    expect(reported).not.toMatch(/alt\s*=/);
    expect(reported).not.toMatch(/\/i\.png/);
    // The scanner assertion above cannot fail on its own: this test's input
    // has a matching label, so findings is [] under both the correct and the
    // naive strip, and `reported` is "[]" either way (mutation-checked).
    // The discriminating check therefore asks stripTags — the function the
    // scanner uses to read label text — directly.
    const stripped = stripTags('<img alt="a > b" src="/i.png">Accept terms');
    expect(stripped).toBe('Accept terms');
    expect(stripped).not.toMatch(/src\s*=/);
    expect(stripped).not.toMatch(/alt\s*=/);
    expect(stripped).not.toMatch(/\/i\.png/);
  });
});
