// SPDX-License-Identifier: EUPL-1.2
import { describe, expect, it } from 'vitest';

import { CITATION_DISCLAIMER } from '../../src/citations.js';
import { detectOverlays } from '../../src/detect.js';
import { explainOverlay } from '../../src/explanation.js';
import { REGISTRY } from '../../src/signatures/index.js';

const FIXED_CLOCK = () => '2026-05-20T00:00:00.000Z';

describe('explainOverlay (B2.5)', () => {
  it('selection: no detection -> detected=false, empty text, no steps', async () => {
    const report = await detectOverlays(
      { html: '<html><body><h1>Hello</h1></body></html>' },
      { now: FIXED_CLOCK },
    );
    const ex = explainOverlay(report);
    expect(ex.detected).toBe(false);
    expect(ex.vendorNames).toEqual([]);
    expect(ex.does).toBe('');
    expect(ex.doesNotDo).toBe('');
    expect(ex.dutyRemains).toBe('');
    expect(ex.replacementSteps).toEqual([]);
    expect(ex.disclaimer).toBe(CITATION_DISCLAIMER);
  });

  it('selection: detected widget is named (display name, fact of presence only)', async () => {
    const report = await detectOverlays(
      { html: '<script src="https://acsbapp.com/x.js"></script>' },
      { now: FIXED_CLOCK },
    );
    const ex = explainOverlay(report);
    expect(ex.detected).toBe(true);
    const accessibe = REGISTRY.find((v) => v.id === 'accessibe');
    expect(ex.vendorNames).toEqual([accessibe?.displayName]);
    expect(ex.does.length).toBeGreaterThan(0);
    expect(ex.doesNotDo.length).toBeGreaterThan(0);
    expect(ex.dutyRemains).toMatch(/stays with the site owner/);
  });

  it('exactly three replacement steps when detected', async () => {
    const report = await detectOverlays(
      { html: '<script src="https://cdn.userway.org/y.js"></script>' },
      { now: FIXED_CLOCK },
    );
    const ex = explainOverlay(report);
    expect(ex.replacementSteps).toHaveLength(3);
    for (const step of ex.replacementSteps) {
      expect(step.length).toBeGreaterThan(20);
    }
  });

  it('Swedish copy selected by language', async () => {
    const report = await detectOverlays(
      { html: '<script src="https://acsbapp.com/x.js"></script>' },
      { now: FIXED_CLOCK },
    );
    const ex = explainOverlay(report, 'sv');
    expect(ex.detected).toBe(true);
    expect(ex.dutyRemains).toMatch(/ligger kvar hos/);
    expect(ex.replacementSteps).toHaveLength(3);
    expect(ex.replacementSteps[0]).toMatch(/Mät utan widgeten/);
  });

  it('no accusations and no supplier claims beyond presence', async () => {
    const report = await detectOverlays(
      { html: '<script src="https://acsbapp.com/x.js"></script>' },
      { now: FIXED_CLOCK },
    );
    const ex = explainOverlay(report);
    const all = [ex.does, ex.doesNotDo, ex.dutyRemains, ...ex.replacementSteps]
      .join(' ')
      .toLowerCase();
    for (const banned of ['fraud', 'scam', 'illegal', 'violat', 'non-conform', 'must be removed']) {
      expect(all).not.toContain(banned);
    }
    // The only vendor-specific token allowed is the display name itself.
    const withoutName = all.replace((ex.vendorNames[0] ?? '').toLowerCase(), '');
    expect(withoutName).not.toContain('accessibe');
  });

  it('unknown vendor id falls back to the id string', async () => {
    const report = await detectOverlays(
      { html: '<html><body>x</body></html>' },
      { now: FIXED_CLOCK },
    );
    const ex = explainOverlay({
      ...report,
      vendorsDetected: [
        {
          vendor: 'some-unknown-widget',
          confidence: 'high',
          signaturesMatched: [],
          firstSeen: '2026-01-01',
          lastVerified: '2026-01-01',
        },
      ],
    });
    expect(ex.detected).toBe(true);
    expect(ex.vendorNames).toEqual(['some-unknown-widget']);
  });
});
