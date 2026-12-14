// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Triage pass (issue #1001): images with alt text and named links are
// asked whether the text describes its target. Below threshold they
// become needs-review findings; unjudged elements are listed with
// the reason. Fixture provider only — no network in tests.

import { createFixtureProvider } from '@ariada-org/semantic-triage';
import type { TriageProvider } from '@ariada-org/semantic-triage';
import { describe, expect, it } from 'vitest';

import {
  ALT_TEXT_MEANING_RULE_ID,
  TRIAGE_DESCRIBES_THRESHOLD,
  applyTriagePass,
  collectTriageCandidates,
} from '../src/triage-pass.js';
import type { UnifiedReport, UnifiedSnapshot } from '../src/types.js';

interface OutlineEntry {
  backendNodeId: number;
  nodeName: string;
  selector: string;
  attributes: Record<string, string>;
}

function snapshotWith(
  outline: OutlineEntry[],
  axNames: Array<{ backendDOMNodeId: number; name: string }> = [],
): UnifiedSnapshot {
  return {
    scanId: 'scan-1',
    url: 'https://example.test/page',
    timestamp: 0,
    axTree: axNames.map((entry, index) => ({
      nodeId: `ax-${index}`,
      backendDOMNodeId: entry.backendDOMNodeId,
      name: { type: 'string', value: entry.name },
    })),
    domOutline: outline,
    perfMetrics: {},
    networkResources: [],
    timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
  } as unknown as UnifiedSnapshot;
}

function reportWith(snapshot: UnifiedSnapshot): UnifiedReport {
  return {
    scanId: 'scan-1',
    url: snapshot.url,
    timestamp: 0,
    snapshot,
    findings: { accessibility: [] },
    conflicts: [],
    stats: { totalViolations: 0, durationMs: 0, analyzersRun: [], elementsScanned: 0 },
  } as unknown as UnifiedReport;
}

const IMAGE = (overrides: Partial<OutlineEntry> = {}): OutlineEntry => ({
  backendNodeId: 11,
  nodeName: 'IMG',
  selector: 'img.main-photo',
  attributes: { alt: 'IMG_2031-final2.jpg', src: '/assets/IMG_2031-final2.jpg?v=3' },
  ...overrides,
});

describe('collectTriageCandidates', () => {
  it('collects images with alt text and extracts the file name', () => {
    const candidates = collectTriageCandidates(snapshotWith([IMAGE()]));
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      kind: 'image',
      text: 'IMG_2031-final2.jpg',
      fileName: 'IMG_2031-final2.jpg',
    });
  });

  it('skips images without alt text and decorative alt=""', () => {
    const candidates = collectTriageCandidates(snapshotWith([
      IMAGE({ attributes: { src: '/a.png' } }),
      IMAGE({ backendNodeId: 12, selector: 'img.decor', attributes: { alt: '', src: '/b.png' } }),
    ]));
    expect(candidates).toHaveLength(0);
  });

  it('collects links by aria-label first, then accessible name', () => {
    const snapshot = snapshotWith(
      [
        { backendNodeId: 21, nodeName: 'A', selector: 'a.cta', attributes: { href: '/pricing', 'aria-label': 'See pricing plans' } },
        { backendNodeId: 22, nodeName: 'A', selector: 'a.more', attributes: { href: '/about' } },
        { backendNodeId: 23, nodeName: 'A', selector: 'a.empty', attributes: { href: '/x' } },
        { backendNodeId: 24, nodeName: 'A', selector: 'a.nohref', attributes: {} },
      ],
      [
        { backendDOMNodeId: 22, name: 'About our team' },
        { backendDOMNodeId: 23, name: '' },
      ],
    );
    const candidates = collectTriageCandidates(snapshot);
    expect(candidates.map((c) => [c.kind, c.text])).toEqual([
      ['link', 'See pricing plans'],
      ['link', 'About our team'],
    ]);
  });

  it('neighbouring text is capped at 200 characters', () => {
    const longName = 'word '.repeat(60).trim();
    const snapshot = snapshotWith([IMAGE()], [
      { backendDOMNodeId: 9, name: longName },
      { backendDOMNodeId: 11, name: 'IMG_2031-final2.jpg' },
      { backendDOMNodeId: 12, name: longName },
    ]);
    const [candidate] = collectTriageCandidates(snapshot);
    expect(candidate?.neighbours.length).toBeLessThanOrEqual(200);
    expect(candidate?.neighbours).toContain('word');
  });
});

describe('applyTriagePass', () => {
  it('below threshold: needs-review finding with confidence, section recorded', async () => {
    const report = reportWith(snapshotWith([IMAGE()]));
    const provider = createFixtureProvider({ answers: { q: { type: 'noul', noul: 0.1 } } });
    await applyTriagePass(report, provider);
    const findings = report.findings['accessibility'] ?? [];
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      ruleId: ALT_TEXT_MEANING_RULE_ID,
      severity: 'moderate',
      needsReview: true,
      criterion: '1.1.1',
      scanId: 'scan-1',
    });
    expect(findings[0]?.confidence).toBeCloseTo(0.9, 5);
    expect(findings[0]?.message).toContain('probability it describes: 0.10');
    expect(TRIAGE_DESCRIBES_THRESHOLD).toBe(0.6);
    expect(report.triage).toMatchObject({
      provider: 'fixture',
      host: 'in-process',
      bytesSent: 0,
      evaluated: 1,
      unevaluated: [],
    });
  });

  it('above threshold: judged and clear, no finding', async () => {
    const report = reportWith(snapshotWith([IMAGE()]));
    const provider = createFixtureProvider({ answers: { q: { type: 'noul', noul: 0.95 } } });
    await applyTriagePass(report, provider);
    expect(report.findings['accessibility']).toHaveLength(0);
    expect(report.triage?.evaluated).toBe(1);
    expect(report.triage?.unevaluated).toEqual([]);
  });

  it('unevaluated provider result is listed with its reason', async () => {
    const report = reportWith(snapshotWith([IMAGE()]));
    const provider = createFixtureProvider({ failWith: 'rate-limited' });
    await applyTriagePass(report, provider);
    expect(report.findings['accessibility']).toHaveLength(0);
    expect(report.triage?.evaluated).toBe(0);
    expect(report.triage?.unevaluated).toEqual([
      expect.objectContaining({
        selector: 'img.main-photo',
        ruleId: ALT_TEXT_MEANING_RULE_ID,
        reason: 'rate-limited',
      }),
    ]);
  });

  it('a throwing provider degrades to a listed network-error, never a crash', async () => {
    const report = reportWith(snapshotWith([IMAGE()]));
    const throwing: TriageProvider = {
      id: 'thrower',
      async evaluate() {
        throw new Error('socket gone');
      },
    };
    await applyTriagePass(report, throwing);
    expect(report.findings['accessibility']).toHaveLength(0);
    expect(report.triage?.unevaluated).toEqual([
      expect.objectContaining({ reason: 'network-error', detail: 'socket gone' }),
    ]);
  });

  it('threshold option overrides the default', async () => {
    const report = reportWith(snapshotWith([IMAGE()]));
    const provider = createFixtureProvider({ answers: { q: { type: 'noul', noul: 0.1 } } });
    await applyTriagePass(report, provider, { threshold: 0.05 });
    expect(report.findings['accessibility']).toHaveLength(0);
    expect(report.triage?.evaluated).toBe(1);
  });
});

describe('applyTriagePass — finding scoring', () => {
  function reportWithFindings(): UnifiedReport {
    const snapshot = snapshotWith([], []);
    return {
      scanId: 'scan-1',
      url: snapshot.url,
      timestamp: 0,
      snapshot,
      findings: {
        accessibility: [
          {
            id: 'f-footer',
            scanId: 'scan-1',
            domain: 'accessibility',
            ruleId: 'icon-contrast',
            severity: 'critical',
            element: { selector: 'footer img' },
            message: 'Icon contrast too low',
          },
          {
            id: 'f-checkout',
            scanId: 'scan-1',
            domain: 'accessibility',
            ruleId: 'checkout-label',
            severity: 'moderate',
            element: { selector: 'button.checkout' },
            message: 'Button label unclear',
          },
        ],
      },
      conflicts: [],
      stats: { totalViolations: 2, durationMs: 0, analyzersRun: [], elementsScanned: 0 },
    } as unknown as UnifiedReport;
  }

  const scoringProvider: TriageProvider = {
    id: 'stub',
    async evaluate(request) {
      const state = request.state as { ruleId: string };
      const score = state.ruleId.includes('checkout') ? 3.5 : 0.2;
      return {
        status: 'answered',
        model: 'stub',
        answers: {
          q: {
            type: 'score',
            score,
            confidence: 0.9,
            legend: {
              '0': 'cosmetic',
              '1': 'minor inconvenience',
              '2': 'should fix',
              '3': 'important',
              '4': 'fix first',
            },
            probabilities: { '0': 0, '1': 0, '2': 0, '3': 0, '4': 1 },
          },
        },
      };
    },
  };

  it('scores pre-existing findings in place and counts them', async () => {
    const report = reportWithFindings();
    await applyTriagePass(report, scoringProvider);
    const findings = report.findings['accessibility'] ?? [];
    expect(findings.find((f) => f.ruleId === 'checkout-label')?.triageScore).toBe(3.5);
    expect(findings.find((f) => f.ruleId === 'icon-contrast')?.triageScore).toBe(0.2);
    expect(report.triage?.scored).toBe(2);
    expect(report.triage?.evaluated).toBe(0);
  });

  it('scoring failure leaves findings unscored and lists them unevaluated', async () => {
    const report = reportWithFindings();
    const provider = createFixtureProvider({ failWith: 'overloaded' });
    await applyTriagePass(report, provider);
    const findings = report.findings['accessibility'] ?? [];
    expect(findings.every((f) => f.triageScore === undefined)).toBe(true);
    expect(report.triage?.scored).toBe(0);
    expect(report.triage?.unevaluated).toHaveLength(2);
    expect(report.triage?.unevaluated[0]).toMatchObject({
      ruleId: 'icon-contrast',
      reason: 'overloaded',
    });
  });
});
