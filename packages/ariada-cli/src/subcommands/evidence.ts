// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { execFile } from 'node:child_process';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve as resolvePath } from 'node:path';
import { promisify } from 'node:util';

import type { MultiDomainReport } from '@ariada-org/core-engine';
import {
  allFindings,
  criteriaOf,
  emitEn301549,
  emitVpat,
  findingsToViolations,
  type ReportMeta,
  type ScanLikeReport,
} from '@ariada-org/evidence-emitter';

import { CliError, emitError } from '../errors.js';
import { EXIT_INVALID_ARGS, EXIT_OK, EXIT_RUNTIME_ERROR, type ExitCode } from '../exit-codes.js';

import { renderEvidenceHtml } from './render-evidence-html.js';

const execFileAsync = promisify(execFile);
type EvidenceFormat = 'vpat' | 'en301549';

/**
 * User-facing options for the evidence export command.
 */
export interface EvidenceExportOptions {
  format?: EvidenceFormat;
  out?: string;
  /** Name of the checked product (`--product-name`). Defaults to the domain
   *  of the first scanned surface. */
  productName?: string;
  /** Version of the checked product (`--product-version`). Defaults to
   *  "not specified" — never our own commit, which is `toolVersion`. */
  productVersion?: string;
}

/**
 * Payload passed to an optional detached signing/timestamp integration.
 */
export interface EvidenceSignaturePayload {
  commitSha: string;
  format: EvidenceFormat;
  artifact: string;
}

/**
 * Injected side-effect hooks; the default command path only reads Git locally.
 */
export interface EvidenceExportHooks {
  getHeadSha?: () => Promise<string>;
  /** Optional signing/timestamp hook. Tests inject it; the default path does no network I/O. */
  sign?: (payload: EvidenceSignaturePayload) => Promise<string | undefined>;
}

/**
 * Convert a saved MultiDomainReport into a Git-anchored VPAT or EN evidence file.
 */
export async function runEvidenceExport(
  inputPath: string,
  options: EvidenceExportOptions,
  stdout: NodeJS.WritableStream = process.stdout,
  stderr: NodeJS.WritableStream = process.stderr,
  hooks: EvidenceExportHooks = {},
): Promise<ExitCode> {
  const format = options.format ?? 'vpat';
  if (format !== 'vpat' && format !== 'en301549') {
    emitError(new CliError('E_INVALID_OPTION', `Unknown evidence format: ${format}`), stderr);
    return EXIT_INVALID_ARGS;
  }
  if (!options.out) {
    emitError(new CliError('E_INVALID_OPTION', 'Provide --out <path> for evidence output'), stderr);
    return EXIT_INVALID_ARGS;
  }

  try {
    const report = JSON.parse(await readFile(inputPath, 'utf8')) as MultiDomainReport;
    const commitSha = await (hooks.getHeadSha ?? readHeadSha)();
    // The scan→violation mapping (including criterion normalisation) lives in
    // the emitter package as the single source of truth. A local copy here is
    // how `122` stopped reaching criterion 1.2.2 (bug B1).
    const violations = findingsToViolations(report as unknown as ScanLikeReport);
    const evaluationDate = await resolveEvaluationDate(report, inputPath);
    const meta = buildMeta(report, commitSha, options, evaluationDate);
    const emitted = format === 'vpat' ? emitVpat(violations, meta) : emitEn301549(violations, meta);
    const json = JSON.stringify(emitted, null, 2);
    const signature = await hooks.sign?.({ commitSha, format, artifact: json });
    const html = renderEvidenceHtml({
      format,
      commitSha,
      report,
      json,
      autoVerified: violations.length,
      manualReviewRequired: countManualReviewFindings(report),
      ...(signature !== undefined ? { signature } : {}),
    });
    const dest = resolvePath(options.out);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, html, 'utf8');
    stdout.write(`Wrote ${dest}\n`);
    return EXIT_OK;
  } catch (err) {
    emitError(
      new CliError('E_OUTPUT_WRITE', err instanceof Error ? err.message : String(err), {
        inputPath,
      }),
      stderr,
    );
    return EXIT_RUNTIME_ERROR;
  }
}

async function readHeadSha(): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' });
  return stdout.trim();
}

function buildMeta(
  report: MultiDomainReport,
  commitSha: string,
  options: EvidenceExportOptions,
  evaluationDate: string,
): ReportMeta {
  return {
    // B3: the checked product's name — explicit option, else the domain of
    // the first scanned surface. Not an internal placeholder phrase.
    productName: options.productName ?? domainOfFirstSurface(report),
    // B4: the checked product's version and this tool's version are two
    // different facts. Stamping our commit as the product's version was the bug.
    productVersion: options.productVersion ?? 'not specified',
    toolVersion: commitSha,
    evaluator: 'Ariada CLI evidence export',
    evaluationDate,
    scope: report.sites.join(', '),
    methodology:
      `Automated evidence export. Tool version (this scanner's commit): ${commitSha}; ` +
      "the checked product's version is recorded separately as productVersion. " +
      'Auto-verified criteria come from machine-detected WCAG mappings. ' +
      'Manual review is required for criteria not covered by the scan input.',
  };
}

/** Domain (hostname) of the first scanned surface, for the default product name. */
function domainOfFirstSurface(report: MultiDomainReport): string {
  const first = report.sites[0];
  if (!first) return 'not specified';
  try {
    const hostname = new URL(first).hostname;
    if (hostname) return hostname;
  } catch {
    // Not an absolute URL (a fixture label, a bare host/path): fall through.
  }
  const bare = first.split('/')[0]?.split(':')[0];
  return bare && bare.length > 0 ? bare : first;
}

/**
 * B2: the evaluation date comes from the scan data — a timestamp recorded in
 * the report JSON (`evaluationDate` / `generatedAt` / `scannedAt` /
 * `timestamp`, top-level or under `meta` / `producedBy`) — and only then from
 * the report file's own modification time, which is when the scan artefact
 * was written. It is never a hardcoded epoch: an epoch candidate counts as
 * absent and falls through to the next source.
 */
async function resolveEvaluationDate(report: MultiDomainReport, inputPath: string): Promise<string> {
  const bag = report as unknown as Record<string, unknown>;
  const candidates: unknown[] = [
    bag['evaluationDate'],
    bag['generatedAt'],
    bag['scannedAt'],
    bag['timestamp'],
    nestedDate(bag['meta'], ['evaluationDate', 'generatedAt', 'scannedAt', 'timestamp']),
    nestedDate(bag['producedBy'], ['scannedAt', 'generatedAt', 'timestamp', 'evaluationDate']),
  ];
  for (const candidate of candidates) {
    const date = coerceDate(candidate);
    if (date) return date;
  }
  const { mtime } = await stat(inputPath);
  const fromFile = coerceDate(mtime.getTime());
  if (fromFile) return fromFile;
  // Unreachable for a real file (its mtime is a real instant); kept so the
  // return type stays honest instead of inventing an epoch.
  return mtime.toISOString().slice(0, 10);
}

function nestedDate(bag: unknown, keys: string[]): unknown {
  if (typeof bag !== 'object' || bag === null) return undefined;
  const record = bag as Record<string, unknown>;
  for (const key of keys) {
    if (record[key] !== undefined) return record[key];
  }
  return undefined;
}

/** Coerce an ISO string / epoch-ms number / Date to YYYY-MM-DD, or undefined
 *  when absent, unparseable, or the Unix epoch itself. */
function coerceDate(value: unknown): string | undefined {
  let ms: number | undefined;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    ms = value;
  } else if (typeof value === 'string' && value.length > 0) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed > 0) ms = parsed;
  }
  if (ms === undefined) return undefined;
  const iso = new Date(ms).toISOString();
  // The epoch instant itself (1970-01-01T00:00:00.000Z) is the placeholder
  // this bug shipped; a scan genuinely taken that day is not a real case.
  return iso === '1970-01-01T00:00:00.000Z' ? undefined : iso.slice(0, 10);
}

function countManualReviewFindings(report: MultiDomainReport): number {
  return allFindings(report as unknown as ScanLikeReport).filter(
    (finding) => criteriaOf(finding).length === 0,
  ).length;
}
