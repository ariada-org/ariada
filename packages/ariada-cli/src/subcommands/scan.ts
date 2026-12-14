// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';

import type { UnifiedReport } from '@ariada-org/core-engine';

import { CliError, emitError } from '../errors.js';
import {
  EXIT_OK,
  EXIT_VIOLATIONS,
  EXIT_INVALID_ARGS,
  EXIT_RUNTIME_ERROR,
  type ExitCode,
} from '../exit-codes.js';
import { provenance } from '../origin.js';
import { scanFailureCode } from '../scan-failure-code.js';

import {
  TRIAGE_KINDS,
  buildTriageProvider,
  type TriageCommandOptions,
} from './triage-provider.js';

/**
 *
 */
export interface ScanOptions extends TriageCommandOptions {
  outputDir?: string;
  browser?: 'chromium' | 'firefox' | 'webkit';
  format?: 'human' | 'json' | 'both';
  severityThreshold?: 'minor' | 'moderate' | 'serious' | 'critical';
  timeoutMs?: number;
}

const SEVERITY_RANK: Record<string, number> = {
  minor: 1,
  moderate: 2,
  serious: 3,
  critical: 4,
};

function isValidUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

const BROWSERS = ['chromium', 'firefox', 'webkit'] as const;
const FORMATS = ['human', 'json', 'both'] as const;

/** Whether a flag carries one of the values the command accepts, saying so if not. */
function isOneOf(
  value: string,
  allowed: readonly string[],
  flag: string,
  stderr: NodeJS.WritableStream,
): boolean {
  if (allowed.includes(value)) return true;
  emitError(
    new CliError('E_INVALID_OPTION', `Unknown ${flag}: ${value}`, { allowed: [...allowed] }),
    stderr,
  );
  return false;
}

/** What the arguments mean once every one of them has been checked. */
interface CheckedScanArgs {
  url: string;
  threshold: string;
  browser: NonNullable<ScanOptions['browser']>;
  format: NonNullable<ScanOptions['format']>;
  outputDir: string;
  timeoutMs: number;
}

/**
 * Check every argument before anything is launched, reporting the first fault.
 *
 * The checked values and the exit code are returned as different answers,
 * because the caller has to be able to tell "here is what you asked for" from
 * "here is why I will not".
 */
function checkScanArgs(
  url: string | undefined,
  options: ScanOptions,
  stderr: NodeJS.WritableStream,
): { ok: true; args: CheckedScanArgs } | { ok: false; code: ExitCode } {
  if (!url || url.length === 0) {
    emitError(new CliError('E_INVALID_OPTION', 'Missing required argument: <url>'), stderr);
    return { ok: false, code: EXIT_INVALID_ARGS };
  }
  if (!isValidUrl(url)) {
    emitError(
      new CliError('E_INVALID_URL', `Argument is not a parseable http(s) URL: ${url}`, { url }),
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

  const browser = options.browser ?? 'chromium';
  if (!isOneOf(browser, BROWSERS, '--browser', stderr)) {
    return { ok: false, code: EXIT_INVALID_ARGS };
  }

  const format = options.format ?? 'human';
  if (!isOneOf(format, FORMATS, '--format', stderr)) {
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
      url,
      threshold,
      browser,
      format,
      outputDir: resolvePath(options.outputDir ?? './ariada-output'),
      timeoutMs: options.timeoutMs ?? 30_000,
    },
  };
}

/**
 * Write the machine-readable envelope beside the human output.
 *
 * Hands back the fault rather than exiting on it, so every exit code this
 * command can return is decided in one place.
 */
async function writeScanJson(
  outputDir: string,
  envelope: unknown,
  announcePath: boolean,
  stdout: NodeJS.WritableStream,
): Promise<Error | undefined> {
  try {
    await mkdir(outputDir, { recursive: true });
    const jsonPath = resolvePath(outputDir, 'scan.json');
    await writeFile(jsonPath, `${JSON.stringify(envelope, null, 2)}\n`, 'utf8');
    if (announcePath) stdout.write(`Wrote ${jsonPath}\n`);
    return undefined;
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

interface FindingLike {
  ruleId?: string;
  severity?: string;
  message?: string;
}

interface ReportLike {
  scanId?: string;
  url?: string;
  findings?: Record<string, FindingLike[]> | FindingLike[];
}

function flattenFindings(report: ReportLike): FindingLike[] {
  const f = report.findings;
  if (!f) return [];
  if (Array.isArray(f)) return f;
  return Object.values(f).flat();
}

function countByImpact(findings: FindingLike[]): Record<string, number> {
  const out: Record<string, number> = { critical: 0, serious: 0, moderate: 0, minor: 0 };
  for (const finding of findings) {
    const sev = finding.severity ?? 'moderate';
    if (sev in out) {
      const current = out[sev] ?? 0;
      out[sev] = current + 1;
    }
  }
  return out;
}

function shouldFail(findings: FindingLike[], threshold: string): boolean {
  const thresholdRank = SEVERITY_RANK[threshold] ?? SEVERITY_RANK['moderate'] ?? 2;
  for (const finding of findings) {
    const sev = finding.severity ?? 'moderate';
    const rank = SEVERITY_RANK[sev] ?? 2;
    if (rank >= thresholdRank) return true;
  }
  return false;
}

function formatHuman(
  url: string,
  findings: FindingLike[],
  counts: Record<string, number>,
  fail: boolean,
  durationMs: number,
  triageFindings: FindingLike[] = [],
  triageSection?: UnifiedReport['triage'],
): string {
  const total = findings.length;
  const status = fail ? `✗ ${total} violation${total === 1 ? '' : 's'}` : '✓ 0 violations';
  const breakdown = `${counts['critical'] ?? 0} critical · ${counts['serious'] ?? 0} serious · ${counts['moderate'] ?? 0} moderate · ${counts['minor'] ?? 0} minor`;
  const body = findings
    .slice(0, 25)
    .map((f) => `  • ${f.ruleId ?? 'unknown'} [${f.severity ?? '?'}] ${f.message ?? ''}`)
    .join('\n');
  const truncated = findings.length > 25 ? `\n  ... and ${findings.length - 25} more` : '';
  let triageText = '';
  if (triageSection !== undefined) {
    const lines = triageFindings
      .slice(0, 25)
      .map((f) => `  • ${f.ruleId ?? 'unknown'} [needs-review] ${f.message ?? ''}`);
    for (const entry of triageSection.unevaluated) {
      const detail = entry.detail === undefined ? '' : ` — ${entry.detail}`;
      lines.push(`  • unevaluated ${entry.selector} (${entry.ruleId}): ${entry.reason}${detail}`);
    }
    triageText =
      `\n\n  Triage (${triageSection.provider} -> ${triageSection.host}, ` +
      `${triageSection.bytesSent} bytes sent, ${triageSection.evaluated} evaluated, ` +
      `${triageSection.scored} scored, ${triageSection.unevaluated.length} unevaluated):\n${lines.join('\n')}`;
  }
  return `ariada scan — ${url}\n\n  ${status} · ${breakdown}\n\n${body}${truncated}${triageText}\n\n  Duration: ${Math.round(durationMs)} ms\n`;
}

type ScanFunction = (
  url: string,
  opts: Record<string, unknown>,
) => Promise<{ report: ReportLike }>;

/** The injected scanner, or the real one lazy-loaded on first use. */
function resolveScanFunction(coreScan: ScanFunction | undefined): ScanFunction {
  return (
    coreScan ??
    (async (u: string, opts: Record<string, unknown>) => {
      // Lazy-load to avoid Playwright import cost on validation-only paths.
      const mod = (await import('@ariada-org/core-playwright')) as {
        scan: ScanFunction;
      };
      return mod.scan(u, opts);
    })
  );
}

/**
 * Run the scanner, reporting its failure here so the caller decides the
 * exit code in one place.
 */
async function scanReportOrFailure(
  scanFn: ScanFunction,
  args: CheckedScanArgs,
  stderr: NodeJS.WritableStream,
): Promise<{ ok: true; report: ReportLike } | { ok: false }> {
  try {
    const result = await scanFn(args.url, {
      timeoutMs: args.timeoutMs,
      playwright: { browser: args.browser, headless: true },
    });
    return { ok: true, report: result.report };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitError(new CliError(scanFailureCode(message), message, { url: args.url }), stderr);
    return { ok: false };
  }
}

/**
 * The configured triage pass, when one is configured.
 *
 * Needs-review findings are questions, not violations: the caller keeps
 * them out of the counts and the exit gate, and renders them in their own
 * section. A pass that fails is reported and the scan carries on; the
 * rule-id set is read before the pass runs, so those findings stay
 * questions even then.
 */
async function applyConfiguredTriage(
  options: ScanOptions,
  report: ReportLike,
  stderr: NodeJS.WritableStream,
): Promise<ReadonlySet<string>> {
  const triageProvider = buildTriageProvider(options);
  if (triageProvider === undefined) return new Set();
  let triageRuleIds: ReadonlySet<string> = new Set();
  try {
    const engine = await import('@ariada-org/core-engine');
    triageRuleIds = engine.TRIAGE_RULE_IDS;
    await engine.applyTriagePass(report as unknown as UnifiedReport, triageProvider);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`triage pass failed, continuing without it: ${message}\n`);
  }
  return triageRuleIds;
}

/**
 * The JSON envelope, when the format asks for one.
 *
 * Hands back the exit code for an unwritable output, and undefined when
 * there is nothing to report, so every exit code stays decided by the
 * caller.
 */
async function writeScanEnvelopeIfRequested(
  args: CheckedScanArgs,
  report: ReportLike,
  findings: FindingLike[],
  counts: Record<string, number>,
  fail: boolean,
  startedAt: number,
  durationMs: number,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream,
): Promise<ExitCode | undefined> {
  if (args.format !== 'json' && args.format !== 'both') return undefined;
  const envelope = {
    $schema: 'https://ariada.org/schemas/cli-scan.v1.json',
    // The scan time is taken from the pass itself, not from the moment of
    // writing: the report says when we looked, not when it was serialised.
    producedBy: provenance(() => new Date(startedAt)),
    url: args.url,
    scanId: report.scanId,
    startedAt: new Date(startedAt).toISOString(),
    completedAt: new Date(startedAt + durationMs).toISOString(),
    durationMs,
    summary: {
      total: findings.length,
      byImpact: counts,
    },
    report,
    exitCode: fail ? EXIT_VIOLATIONS : EXIT_OK,
  };
  const fault = await writeScanJson(args.outputDir, envelope, args.format === 'json', stdout);
  if (fault) {
    emitError(new CliError('E_OUTPUT_WRITE', fault.message, { outputDir: args.outputDir }), stderr);
    return EXIT_RUNTIME_ERROR;
  }
  return undefined;
}

/**
 * Run a single-URL scan using @ariada-org/core-playwright + the default analyzer
 * pack. Returns 0 (no violations), 1 (violations), 2 (invalid args), or 3
 * (runtime error such as navigation failure).
 *
 * `coreScan` is injected for testability: in unit tests, supply a stub; the
 * default real implementation lazy-loads @ariada-org/core-playwright so that
 * argument-validation paths (which exit early) never instantiate Playwright.
 */
export async function runScan(
  url: string | undefined,
  options: ScanOptions,
  stdout: NodeJS.WritableStream = process.stdout,
  stderr: NodeJS.WritableStream = process.stderr,
  coreScan?: ScanFunction,
): Promise<ExitCode> {
  const checked = checkScanArgs(url, options, stderr);
  if (!checked.ok) return checked.code;
  const args = checked.args;

  const startedAt = Date.now();
  const scanned = await scanReportOrFailure(resolveScanFunction(coreScan), args, stderr);
  if (!scanned.ok) return EXIT_RUNTIME_ERROR;
  const report = scanned.report;
  const durationMs = Date.now() - startedAt;

  const triageRuleIds = await applyConfiguredTriage(options, report, stderr);

  const allFindings = flattenFindings(report);
  const triageFindings = allFindings.filter((f) => triageRuleIds.has(f.ruleId ?? ''));
  const findings = allFindings.filter((f) => !triageRuleIds.has(f.ruleId ?? ''));
  const counts = countByImpact(findings);
  const fail = shouldFail(findings, args.threshold);

  if (args.format === 'human' || args.format === 'both') {
    stdout.write(
      formatHuman(
        args.url,
        findings,
        counts,
        fail,
        durationMs,
        triageFindings,
        (report as unknown as UnifiedReport).triage,
      ),
    );
  }

  const writeFaultCode = await writeScanEnvelopeIfRequested(
    args,
    report,
    findings,
    counts,
    fail,
    startedAt,
    durationMs,
    stdout,
    stderr,
  );
  if (writeFaultCode !== undefined) return writeFaultCode;

  return fail ? EXIT_VIOLATIONS : EXIT_OK;
}
