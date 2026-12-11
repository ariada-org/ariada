// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB)
// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from 'vitest';

import { applyTier0Remediations } from './remediate.js';

function docWith(html: string): Document {
  document.body.innerHTML = html;
  return document;
}

describe('tier-0 contrast remediation', () => {
  it('recolours genuinely low-contrast text on a plain background', () => {
    const doc = docWith('<p id="a" style="color:rgb(153,153,153);background:rgb(255,255,255)">low</p>');
    const { fixes } = applyTier0Remediations(doc);
    expect(fixes.filter((f) => f.rule === 'color-contrast')).toHaveLength(1);
  });

  it('leaves text alone when a background image sits on the path to the opaque background', () => {
    const doc = docWith(
      '<div style="background-image:linear-gradient(rgb(0,0,0),rgb(0,0,0))"><p id="a" style="color:rgb(255,255,255)">over image</p></div>',
    );
    const { fixes } = applyTier0Remediations(doc);
    expect(fixes.filter((f) => f.rule === 'color-contrast')).toHaveLength(0);
    expect(doc.getElementById('a')?.getAttribute('style')).not.toContain('important');
  });

  it('leaves text alone when the background image is on the element itself', () => {
    const doc = docWith('<p id="a" style="color:rgb(255,255,255);background-image:url(x.png)">self image</p>');
    const { fixes } = applyTier0Remediations(doc);
    expect(fixes.filter((f) => f.rule === 'color-contrast')).toHaveLength(0);
  });
});
