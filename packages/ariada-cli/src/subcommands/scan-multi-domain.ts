// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';

import type {
  DomainModule,
  Finding,
  MultiDomainReport,
  PropertySnapshot,
  TriageReportSection,
  UnifiedReport,
  UnifiedSnapshot,
} from '@ariada-org/core-engine';
import { applyTriagePass, TRIAGE_RULE_IDS } from '@ariada-org/core-engine';
import type { TriageProvider } from '@ariada-org/semantic-triage';

import { CliError, emitError } from '../errors.js';
import {
  EXIT_OK,
  EXIT_VIOLATIONS,
  EXIT_INVALID_ARGS,
  EXIT_RUNTIME_ERROR,
  type ExitCode,
} from '../exit-codes.js';
import { provenance, type WithProvenance } from '../origin.js';
import { ownVersion } from '../own-version.js';
import { scanFailureCode } from '../scan-failure-code.js';

import {
  renderMultiDomainReportHtml,
  renderSupplierLetterHtml,
} from './render-multi-domain-report-html.js';
import { renderMultiDomainReport } from './render-multi-domain-report.js';
import { TRIAGE_KINDS, buildTriageProvider } from './triage-provider.js';

/**
 *
 */
export interface MultiDomainScanOptions {
  domains?: string[];
  config?: string;
  outputDir?: string;
  outputFile?: string;
  format?: 'human' | 'json' | 'both' | 'html';
  browser?: 'chromium' | 'firefox' | 'webkit';
  timeoutMs?: number;
  /** Minimum severity that makes the scan exit non-zero. Defaults to `moderate`. */
  severityThreshold?: 'minor' | 'moderate' | 'serious' | 'critical';
  /**
   * Allow scanning loopback/private/link-local destinations. Off by default so
   * a URL argument cannot reach cloud metadata or internal services; enable
   * with `--allow-private` for local development.
   */
  allowPrivate?: boolean;
  /** Semantic triage provider kind; off when absent. */
  triage?: 'jev' | 'generic';
  triageBaseUrl?: string;
  triageModel?: string;
  /** Host-supplied API key (the parser reads ARIADA_TRIAGE_API_KEY). */
  triageApiKey?: string;
}

const SEVERITY_RANK: Record<string, number> = {
  minor: 1,
  moderate: 2,
  serious: 3,
  critical: 4,
};

/** A captured snapshot plus the discovered domains, ready to scan. */
type CaptureFn = (
  url: string,
  opts: { browser: string; timeoutMs: number; allowPrivate: boolean },
) => Promise<UnifiedSnapshot>;

type DiscoverFn = (opts: { modules?: readonly DomainModule[] }) => Promise<DomainModule[]>;

type ScanFn = (input: {
  snapshots: readonly PropertySnapshot[];
  domains: readonly DomainModule[];
}) => Promise<MultiDomainReport>;

/**
 * A multi-domain report carrying its own attribution at the top level.
 *
 * The signed conformity record's vocabulary (`docs/prd/CONFORMANCE_ATTESTATION_SPEC_v0.1.md`)
 * names the producing tool's version under `method.tools[].version` and the
 * moment of issue under `validity.issued`. This flat report is not that
 * attestation predicate, so the same two facts ride here under the flat names
 * the neighbouring tooling already speaks: `toolVersion` (as in the evidence
 * emitter's `ReportMeta.toolVersion`) and `generatedAt` (the name the
 * evidence importer's date resolver already reads from a saved report).
 * Stamped once, at this emitter — never at a renderer — so every consumer of
 * the report object (JSON writer, HTML and text renderers, evidence export)
 * carries them. The core-engine report type does not declare these fields;
 * they are added here, where the CLI knows its own version.
 */
export type AttributedMultiDomainReport = MultiDomainReport & {
  /** Version of the tool that produced this report (`ownVersion()`). */
  readonly toolVersion: string;
  /** Moment this report was produced, canonical ISO-8601 UTC. */
  readonly generatedAt: string;
};

/** Stamp a fresh report with who produced it and when. */
function stampAttribution(report: MultiDomainReport): AttributedMultiDomainReport {
  return {
    ...report,
    toolVersion: ownVersion(),
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Run a multi-site, multi-domain scan: capture each URL once, run every selected
 * domain over the shared single pass, and render the combined report — the grid of
 * findings per site and domain, the cross-domain interactions, and where sites
 * diverge. Returns 0 (no findings), 1 (findings present), 2 (bad arguments), or 3
 * (a capture or runtime failure).
 *
 * The capture, discovery and scan functions are injected for testability; the
 * default implementations lazy-load the browser and engine so argument-validation
 * paths never start a browser.
 */
export async function runMultiDomainScan(
  urls: readonly string[],
  options: MultiDomainScanOptions,
  stdout: NodeJS.WritableStream = process.stdout,
  stderr: NodeJS.WritableStream = process.stderr,
  injected?: { capture?: CaptureFn; discover?: DiscoverFn; scan?: ScanFn },
): Promise<ExitCode> {
  const checked = checkMultiDomainArgs(urls, options, stderr);
  if (!checked.ok) return checked.code;
  const { format, threshold, browser, timeoutMs, allowPrivate } = checked.args;

  const capture = injected?.capture ?? defaultCapture;
  const discover = injected?.discover ?? defaultDiscover;
  const scan = injected?.scan ?? defaultScan;

  let report: MultiDomainReport;
  try {
    const snapshots: PropertySnapshot[] = [];
    for (const url of urls) {
      const unified = await capture(url, { browser, timeoutMs, allowPrivate });
      snapshots.push(toPropertySnapshot(unified));
    }
    const domains = await selectDomains(discover, options.domains);
    if (domains.length === 0) {
      emitError(
        new CliError('E_INVALID_OPTION', 'No domains selected or discovered to scan with'),
        stderr,
      );
      return EXIT_INVALID_ARGS;
    }
    report = await scan({ snapshots, domains });
    const triageProvider = buildTriageProvider(options);
    if (triageProvider !== undefined && domains.some((domain) => domain.id === 'accessibility')) {
      try {
        report = await applyMultiDomainTriage(report, snapshots, triageProvider);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        stderr.write(`triage pass failed, continuing without it: ${message}\n`);
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = scanFailureCode(message);
    emitError(new CliError(code, message), stderr);
    return EXIT_RUNTIME_ERROR;
  }

  // Attribution is stamped last, after any triage pass, so the moment and
  // version describe the finished report every output form is built from.
  const attributed = stampAttribution(report);
  const writeFailure = await emitMultiDomainOutput(attributed, format, options, stdout, stderr);
  if (writeFailure !== undefined) return writeFailure;

  return hasFindingsAtOrAbove(attributed, threshold) ? EXIT_VIOLATIONS : EXIT_OK;
}

/** What the arguments mean once every one of them has been checked. */
interface CheckedMultiDomainArgs {
  format: NonNullable<MultiDomainScanOptions['format']>;
  threshold: string;
  browser: NonNullable<MultiDomainScanOptions['browser']>;
  timeoutMs: number;
  allowPrivate: boolean;
}

/**
 * Check every argument before a browser is started, reporting the first fault.
 *
 * The checked values and the exit code come back as different answers, so the
 * caller can tell "here is what you asked for" from "here is why I will not".
 */
function checkMultiDomainArgs(
  urls: readonly string[],
  options: MultiDomainScanOptions,
  stderr: NodeJS.WritableStream,
): { ok: true; args: CheckedMultiDomainArgs } | { ok: false; code: ExitCode } {
  if (urls.length === 0) {
    emitError(new CliError('E_INVALID_OPTION', 'Provide at least one <url> to scan'), stderr);
    return { ok: false, code: EXIT_INVALID_ARGS };
  }
  for (const url of urls) {
    if (!isValidUrl(url)) {
      emitError(
        new CliError('E_INVALID_URL', `Argument is not a parseable http(s) URL: ${url}`, { url }),
        stderr,
      );
      return { ok: false, code: EXIT_INVALID_ARGS };
    }
  }

  const format = options.format ?? 'human';
  if (format !== 'human' && format !== 'json' && format !== 'both' && format !== 'html') {
    emitError(
      new CliError('E_INVALID_OPTION', `Unknown --format: ${format}`, {
        allowed: ['human', 'json', 'both', 'html'],
      }),
      stderr,
    );
    return { ok: false, code: EXIT_INVALID_ARGS };
  }

  const threshold = options.severityThreshold ?? 'moderate';
  if (!(threshold in SEVERITY_RANK)) {
    emitError(
      new CliError('E_INVALID_OPTION', `Unknown --severity-threshold: ${threshold}`, {
        allowed: Object.keys(SEVERITY_RANK),
      }),
      stderr,
    );
    return { ok: false, code: EXIT_INVALID_ARGS };
  }

  if (options.triage !== undefined && !TRIAGE_KINDS.includes(options.triage)) {
    emitError(
      new CliError('E_INVALID_OPTION', `Unknown --triage: ${options.triage}`, {
        allowed: [...TRIAGE_KINDS],
      }),
      stderr,
    );
    return { ok: false, code: EXIT_INVALID_ARGS };
  }
  if (options.triage === 'generic' && !options.triageModel) {
    emitError(
      new CliError('E_INVALID_OPTION', '--triage generic requires --triage-model <name>'),
      stderr,
    );
    return { ok: false, code: EXIT_INVALID_ARGS };
  }

  return {
    ok: true,
    args: {
      format,
      threshold,
      browser: options.browser ?? 'chromium',
      timeoutMs: options.timeoutMs ?? 30_000,
      allowPrivate: options.allowPrivate === true,
    },
  };
}

/**
 * Render the report in whichever forms were asked for.
 *
 * Returns the exit code when a file could not be written, and nothing when all
 * went well — so a failed write ends the command exactly where the successful
 * ones do.
 */
async function emitMultiDomainOutput(
  report: MultiDomainReport,
  format: NonNullable<MultiDomainScanOptions['format']>,
  options: MultiDomainScanOptions,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream,
): Promise<ExitCode | undefined> {
  if (format === 'human' || format === 'both') {
    stdout.write(renderMultiDomainReport(report));
  }
  if (format === 'json' || format === 'both') {
    const written = await writeJson(report, options.outputDir, stderr);
    if (written === undefined) return EXIT_RUNTIME_ERROR;
    if (format === 'json') stdout.write(`Wrote ${written}\n`);
  }
  if (format === 'html') {
    const written = await writeHtml(report, options, stderr);
    if (written === undefined) return EXIT_RUNTIME_ERROR;
    stdout.write(`Wrote ${written}\n`);
    const letterPath = await writeSupplierLetter(report, written, stderr);
    if (letterPath) stdout.write(`Wrote ${letterPath}\n`);
  }
  return undefined;
}

/** Keep only the domains the user asked for, or all discovered when none given. */
async function selectDomains(
  discover: DiscoverFn,
  requested: readonly string[] | undefined,
): Promise<DomainModule[]> {
  const all = await discover({});
  if (!requested || requested.length === 0) return all;
  const wanted = new Set(requested);
  return all.filter((d) => wanted.has(d.id));
}

/** Project the captured snapshot onto the multi-domain `PropertySnapshot` shape. */
function toPropertySnapshot(unified: UnifiedSnapshot): PropertySnapshot {
  return {
    scanId: unified.scanId,
    url: unified.url,
    timestamp: unified.timestamp,
    // Carry the full capture: the rendered HTML the document-level rules read,
    // the cookies and network log the privacy/security domains read, and the
    // rule-library findings the accessibility domain merges in.
    html: unified.html ?? '',
    ...(unified.preConsentHtml !== undefined ? { preConsentHtml: unified.preConsentHtml } : {}),
    ...(unified.consent ? { consent: unified.consent } : {}),
    ...(unified.initialHtml ? { initialHtml: unified.initialHtml } : {}),
    headers: unified.headers ?? {},
    cookies: unified.cookies ?? [],
    networkResources: unified.networkResources,
    axTree: unified.axTree,
    domOutline: unified.domOutline,
    perfMetrics: unified.perfMetrics,
    timings: unified.timings,
    ...(unified.axeFindings ? { axeFindings: unified.axeFindings } : {}),
    ...(unified.originArtifacts ? { originArtifacts: unified.originArtifacts } : {}),
  };
}

function hasFindingsAtOrAbove(report: MultiDomainReport, threshold: string): boolean {
  const minRank = SEVERITY_RANK[threshold] ?? SEVERITY_RANK['moderate'] ?? 2;
  for (const site of report.sites) {
    for (const domain of report.domains) {
      for (const finding of report.grid[site]?.[domain] ?? []) {
        // Triage findings are needs-review candidates, not violations:
        // they must not fail the gate (issue #1001).
        if (TRIAGE_RULE_IDS.has(finding.ruleId)) continue;
        const rank = SEVERITY_RANK[finding.severity] ?? 2;
        if (rank >= minRank) return true;
      }
    }
  }
  return false;
}

async function writeJson(
  report: MultiDomainReport,
  outputDir: string | undefined,
  stderr: NodeJS.WritableStream,
): Promise<string | undefined> {
  const dir = resolvePath(outputDir ?? './ariada-output');
  try {
    await mkdir(dir, { recursive: true });
    const dest = resolvePath(dir, 'multi-domain-report.json');
    // The report exists as evidence, and evidence must say what produced it.
    // Provenance is the first field, so the reader meets it before the
    // findings rather than hunting for it at the end.
    const withProvenance: WithProvenance<MultiDomainReport> = {
      producedBy: provenance(),
      ...report,
    };
    await writeFile(dest, `${JSON.stringify(withProvenance, null, 2)}\n`, 'utf8');
    return dest;
  } catch (err) {
    emitError(
      new CliError('E_OUTPUT_WRITE', err instanceof Error ? err.message : String(err), {
        outputDir: dir,
      }),
      stderr,
    );
    return undefined;
  }
}

async function writeHtml(
  report: MultiDomainReport,
  options: MultiDomainScanOptions,
  stderr: NodeJS.WritableStream,
): Promise<string | undefined> {
  const dest = resolvePath(options.outputFile ?? resolvePath(options.outputDir ?? './ariada-output', 'multi-domain-report.html'));
  try {
    await mkdir(resolvePath(dest, '..'), { recursive: true });
    await writeFile(dest, renderMultiDomainReportHtml(report), 'utf8');
    return dest;
  } catch (err) {
    emitError(
      new CliError('E_OUTPUT_WRITE', err instanceof Error ? err.message : String(err), {
        outputFile: dest,
      }),
      stderr,
    );
    return undefined;
  }
}

/**
 * Run the triage pass per site over the captured snapshots and merge
 * its findings into the accessibility grid cells. Per-site sections
 * ride along on the report as `triage`.
 */
async function applyMultiDomainTriage(
  report: MultiDomainReport,
  snapshots: readonly PropertySnapshot[],
  provider: TriageProvider,
): Promise<MultiDomainReport> {
  const grid: Record<string, Record<string, Finding[]>> = {};
  for (const site of report.sites) {
    grid[site] = { ...(report.grid[site] ?? {}) };
  }
  const sections: Record<string, TriageReportSection> = {};
  for (const snapshot of snapshots) {
    const shell: UnifiedReport = {
      scanId: snapshot.scanId,
      url: snapshot.url,
      timestamp: snapshot.timestamp,
      snapshot: snapshot as unknown as UnifiedSnapshot,
      findings: {},
      conflicts: [],
      stats: {
        totalViolations: 0,
        durationMs: 0,
        analyzersRun: [],
        elementsScanned: snapshot.domOutline.length,
      },
    };
    await applyTriagePass(shell, provider);
    const triageFindings = shell.findings['accessibility'] ?? [];
    const cell = grid[snapshot.url] ?? {};
    if (triageFindings.length > 0) {
      cell['accessibility'] = [...(cell['accessibility'] ?? []), ...triageFindings];
      grid[snapshot.url] = cell;
    }
    if (shell.triage !== undefined) {
      sections[snapshot.url] = shell.triage;
    }
  }
  return { ...report, grid, triage: sections };
}

/**
 * The supplier letter is a supplementary document beside the report: written
 * only when systemic defects exist, and never failing the command — the
 * report itself is already on disk when this runs.
 */
async function writeSupplierLetter(
  report: MultiDomainReport,
  reportPath: string,
  stderr: NodeJS.WritableStream,
): Promise<string | undefined> {
  const letter = renderSupplierLetterHtml(report);
  if (!letter) return undefined;
  const dest = resolvePath(resolvePath(reportPath, '..'), 'supplier-letter.html');
  try {
    await writeFile(dest, letter, 'utf8');
    return dest;
  } catch (err) {
    emitError(
      new CliError('E_OUTPUT_WRITE', err instanceof Error ? err.message : String(err), {
        outputFile: dest,
      }),
      stderr,
    );
    return undefined;
  }
}

const defaultCapture: CaptureFn = async (url, opts) => {
  if (url.startsWith('file:')) return captureLocalFixture(url);
  const playwright = (await import('@ariada-org/core-playwright')) as {
    capture: (u: string, o: Record<string, unknown>) => Promise<UnifiedSnapshot>;
  };
  return playwright.capture(url, {
    timeoutMs: opts.timeoutMs,
    playwright: { browser: opts.browser, headless: true },
    ...(opts.allowPrivate ? { allowPrivate: true } : {}),
  });
};

const defaultDiscover: DiscoverFn = async (opts) => {
  const multiDomain = (await import('@ariada-org/multi-domain/discovery')) as {
    discoverDomains: DiscoverFn;
  };
  return multiDomain.discoverDomains(opts);
};

const defaultScan: ScanFn = async (input) => {
  const engine = (await import('@ariada-org/core-engine')) as { runMultiDomainScan: ScanFn };
  return engine.runMultiDomainScan(input);
};

async function captureLocalFixture(fileUrl: string): Promise<UnifiedSnapshot> {
  const path = fileURLToPath(fileUrl);
  const html = await readFile(path, 'utf8');
  const label = basename(path);
  return {
    scanId: `fixture-${label.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()}`,
    url: `fixture:${label}`,
    timestamp: 0,
    html,
    headers: {},
    cookies: [],
    networkResources: [],
    axTree: [],
    domOutline: extractDomOutline(html),
    perfMetrics: {},
    timings: { navigationMs: 0, axTreeMs: 0, domMs: 0, totalMs: 0 },
  };
}

function extractDomOutline(html: string): NonNullable<UnifiedSnapshot['domOutline']> {
  const out: NonNullable<UnifiedSnapshot['domOutline']> = [];
  const tagRe = /<(h[1-6]|a|button|img|input|select|textarea|p|li|label|script)\b([^>]*)>/gi;
  const counts = new Map<string, number>();
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(html))) {
    const tag = String(match[1]).toLowerCase();
    const rawAttrs = String(match[2] ?? '');
    const attrs = parseAttributes(rawAttrs);
    const count = (counts.get(tag) ?? 0) + 1;
    counts.set(tag, count);
    const id = attrs['id'];
    const cls = attrs['class']?.split(/\s+/).filter(Boolean)[0];
    const selector = id ? `${tag}#${id}` : cls ? `${tag}.${cls}` : `${tag}:nth-of-type(${count})`;
    out.push({
      backendNodeId: out.length + 1,
      nodeName: tag,
      selector,
      ...(Object.keys(attrs).length > 0 ? { attributes: attrs } : {}),
    });
  }
  return out;
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(raw))) {
    const name = String(match[1]).toLowerCase();
    attrs[name] = String(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attrs;
}

function isValidUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'file:';
  } catch {
    return false;
  }
}
