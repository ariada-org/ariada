// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Guard: the domains `ariada scan --help` promises must exist as scan
// domains with at least one rule each, and the help must not imply that
// `list-rules` enumerates them all.
//
// Two different registries sit behind the CLI, and confusing them is how
// the dishonest claim arose (docs/prd/BLOCKERS_FOR_GRANTS_2026-08-01.md
// item 2, corrected here):
//
//   - The scan registry: the built-in domain modules returned by
//     `discoverDomains()` from `@ariada-org/core-engine`. This is the same
//     source the scan command runs — its default discovery goes through
//     `@ariada-org/multi-domain/discovery`, which feeds the engine's
//     built-ins. Each module's `evaluate` emits findings carrying stable
//     ruleIds (`privacy-cbf-cookie`, `sec-hsts-absent`, ...).
//   - `list-rules`: the `@ariada-org/wcag-rules-extended` pack only —
//     accessibility rules (checkout / banking / statement / ... packs).
//     It has never listed the other scan domains' checks.
//
// So a domain named in the scan help is honest if the scan registry
// discovers it AND it fires at least one rule on a fixture that violates
// it. What was dishonest before this guard: the scan help sent the reader
// to `list-rules` as if it showed the scan's coverage, and `list-rules`
// itself described its output as "every registered rule" — a reader who
// compared the two concluded (wrongly, but understandably) that five of
// the six promised domains did not exist.
//
// Domains marked "(planned)" in the help are parsed separately and are
// excluded from the supported set this guard holds to the registry.
import { discoverDomains, runMultiDomainScan } from '@ariada-org/core-engine';
import type { DomainModule, PropertySnapshot } from '@ariada-org/core-engine';
import { describe, expect, it } from 'vitest';

import { buildProgram } from '../src/parser.js';

function descriptions(): { scan: string; domainsOption: string; listRules: string } {
  const sink = { write: () => true } as unknown as NodeJS.WritableStream;
  const { program } = buildProgram(sink, sink);
  const scan = program.commands.find((c) => c.name() === 'scan');
  const listRules = program.commands.find((c) => c.name() === 'list-rules');
  if (!scan || !listRules) throw new Error('scan/list-rules commands missing from parser');
  const domainsOption = scan.options.find((o) => o.long === '--domains');
  return {
    scan: scan.description(),
    domainsOption: domainsOption?.description ?? '',
    listRules: listRules.description(),
  };
}

/** Split on commas and " and " that sit outside parentheses. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? '';
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (depth === 0 && ch === ',') {
      parts.push(current);
      current = '';
      continue;
    }
    if (depth === 0 && text.startsWith(' and ', i)) {
      parts.push(current);
      current = '';
      i += ' and '.length - 1;
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

interface DocumentedDomains {
  supported: string[];
  planned: string[];
}

/**
 * Parse the domain enumeration out of the scan help:
 * "... across every registered domain — accessibility (...), privacy, ...
 * and ai-readiness — and render ...". A token whose parenthetical is
 * exactly "(planned)" is planned; any other parenthetical (the WCAG note
 * after "accessibility") is explanation, not a marker.
 */
function documentedDomains(scanHelp: string): DocumentedDomains {
  const match = /registered domains? — (.+?) — and render/s.exec(scanHelp);
  expect(match, `scan help no longer enumerates domains in the expected shape: ${scanHelp}`).not.toBeNull();
  const enumeration = match?.[1] ?? '';
  const supported: string[] = [];
  const planned: string[] = [];
  for (const token of splitTopLevel(enumeration)) {
    const plannedMatch = /^([a-z][a-z-]*)\s*\(planned\)\s*$/.exec(token);
    if (plannedMatch?.[1]) {
      planned.push(plannedMatch[1]);
      continue;
    }
    const id = token.replace(/\s*\(.*?\)\s*$/, '').trim();
    if (/^[a-z][a-z-]*$/.test(id)) supported.push(id);
  }
  return { supported, planned };
}

/** One snapshot that violates every built-in domain at least once. */
function violatingSnapshot(): PropertySnapshot {
  const html = [
    '<!doctype html><html><head>',
    '<script type="application/ld+json">{not valid json</script>',
    '<script src="https://www.googletagmanager.com/gtm.js"></script>',
    '</head><body>',
    '<img src="/hero.jpg">',
    '<input type="checkbox" checked id="consent">',
    '<button>Click</button>',
    '</body></html>',
  ].join('');
  return {
    scanId: 'help-domains-fixture',
    url: 'https://example.test/',
    timestamp: 0,
    html,
    headers: {},
    cookies: [{ name: '_ga', value: 'x', secure: false, httpOnly: false }],
    networkResources: [
      { url: 'https://www.google-analytics.com/collect', status: 200 },
      { url: 'https://example.test/hero.jpg', status: 200 },
    ],
    axTree: [],
    domOutline: [
      { backendNodeId: 1, nodeName: 'IMG', selector: 'img.hero', attributes: { src: '/hero.jpg' } },
      {
        backendNodeId: 2,
        nodeName: 'INPUT',
        selector: 'input#consent',
        attributes: { type: 'checkbox', checked: '' },
      },
      {
        backendNodeId: 3,
        nodeName: 'SCRIPT',
        selector: 'script.src',
        attributes: { src: 'https://www.googletagmanager.com/gtm.js' },
      },
    ],
    perfMetrics: {},
    timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
    originArtifacts: {},
  };
}

describe('scan help domains vs the registries behind them', () => {
  it('names only domains the scan registry discovers (planned excluded)', () => {
    const { scan } = descriptions();
    const { supported, planned } = documentedDomains(scan);
    expect(supported.length, 'scan help should enumerate at least one domain').toBeGreaterThan(0);
    expect(supported).toContain('accessibility');

    const discoveredIds = discoverDomains({}).map((d: DomainModule) => d.id);
    for (const id of supported) {
      expect(discoveredIds, `scan help promises "${id}" but discoverDomains() does not return it`).toContain(id);
    }
    for (const id of planned) {
      expect(supported, `"${id}" is marked planned and must stay out of the supported set`).not.toContain(id);
    }
  });

  it('every supported domain fires at least one rule on a violating fixture', async () => {
    const { scan } = descriptions();
    const { supported } = documentedDomains(scan);
    const domains = discoverDomains({}).filter((d: DomainModule) => supported.includes(d.id));
    const snapshot = violatingSnapshot();
    const report = await runMultiDomainScan({ snapshots: [snapshot], domains });
    for (const id of supported) {
      const findings = report.grid[snapshot.url]?.[id] ?? [];
      expect(findings.length, `domain "${id}" produced no findings`).toBeGreaterThan(0);
      expect(
        findings.some((f) => typeof f.ruleId === 'string' && f.ruleId.length > 0),
        `domain "${id}" produced no finding with a ruleId`,
      ).toBe(true);
    }
  });

  it('scopes list-rules to the accessibility rules instead of implying it lists every domain', () => {
    const { scan, listRules } = descriptions();
    expect(listRules).not.toMatch(/every registered rule/i);
    expect(listRules).toMatch(/accessibility/i);
    expect(scan).toMatch(/list-rules[^.]*(?:accessibility[^.]*\bonly\b|\bonly\b[^.]*accessibility)/i);
  });

  it('--domains examples name only supported, discovered domains', () => {
    const { scan, domainsOption } = descriptions();
    const { supported } = documentedDomains(scan);
    const discoveredIds = discoverDomains({}).map((d: DomainModule) => d.id);
    const examples = [
      /--domains ([a-z][a-z-]*,[a-z][a-z-]*)/.exec(scan)?.[1],
      /e\.g\. ([a-z][a-z-]*,[a-z][a-z-]*)/.exec(domainsOption)?.[1],
    ].filter((v): v is string => typeof v === 'string');
    expect(examples.length).toBeGreaterThan(0);
    for (const example of examples) {
      for (const id of example.split(',').map((s) => s.trim()).filter(Boolean)) {
        expect(discoveredIds, `--domains example "${id}" is not a discovered domain`).toContain(id);
        expect(supported, `--domains example "${id}" is not a domain the scan help names as supported`).toContain(id);
      }
    }
  });
});
