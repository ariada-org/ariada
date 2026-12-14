// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { readFile, writeFile } from 'node:fs/promises';

import {
  TRIAGE_DESCRIBES_THRESHOLD,
  collectTriageCandidates,
  triageCriteriaFor,
  triageInstructionsFor,
  type UnifiedSnapshot,
} from '@ariada-org/core-engine';
import type { TriageProvider, TriageResult } from '@ariada-org/semantic-triage';

import { CliError, emitError } from '../../errors.js';
import {
  EXIT_OK,
  EXIT_INVALID_ARGS,
  EXIT_RUNTIME_ERROR,
  type ExitCode,
} from '../../exit-codes.js';
import {
  TRIAGE_KINDS,
  buildTriageProvider,
  type TriageCommandOptions,
} from '../../subcommands/triage-provider.js';

/**
 *
 */
export interface DiffTriageOptions extends TriageCommandOptions {
  head: string;
  base: string;
  out?: string;
}

interface TriageCandidateLite {
  kind: 'image' | 'link';
  selector: string;
  text: string;
  fileName?: string;
  neighbours: string;
}

interface JudgedEntry {
  selector: string;
  kind: 'image' | 'link';
  text: string;
  probability: number;
}

interface UnevaluatedEntry {
  selector: string;
  kind: 'image' | 'link';
  reason: string;
  detail?: string;
}

export interface DiffTriageReport {
  provider: string;
  host: string;
  bytesSent: number;
  evaluated: number;
  judgedNotMeaningful: JudgedEntry[];
  unevaluated: UnevaluatedEntry[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function identityOf(candidate: TriageCandidateLite): string {
  return `${candidate.kind}|${candidate.selector}|${candidate.text}`;
}

function candidatesFromEvents(events: unknown[]): TriageCandidateLite[] {
  const candidates: TriageCandidateLite[] = [];
  const seen = new Set<string>();
  for (const rawEvent of events) {
    const event = asRecord(rawEvent);
    if (event === null || event['kind'] !== 'element_scan') continue;
    if (event['status'] === 'scanning') continue;
    const kind = event['elementKind'];
    const text = event['text'];
    const selector = event['selector'];
    if (
      (kind !== 'image' && kind !== 'link') ||
      typeof text !== 'string' ||
      text.trim() === '' ||
      typeof selector !== 'string'
    ) {
      continue;
    }
    const candidate: TriageCandidateLite = { kind, selector, text: text.trim(), neighbours: '' };
    const identity = identityOf(candidate);
    if (!seen.has(identity)) {
      seen.add(identity);
      candidates.push(candidate);
    }
  }
  return candidates;
}

/**
 * Read triage candidates from a scan artifact. Two shapes are
 * supported: a scan report/envelope carrying a snapshot (candidates
 * come from the shared core-engine collector), and a ScanEvent
 * stream whose final element_scan events carry elementKind/text.
 */
async function loadCandidates(path: string): Promise<TriageCandidateLite[]> {
  const parsed = JSON.parse(await readFile(path, 'utf8')) as unknown;
  const root = asRecord(parsed);
  const snapshot =
    asRecord(root?.['snapshot']) ?? asRecord(asRecord(root?.['report'])?.['snapshot']);
  if (snapshot !== null && Array.isArray(snapshot['domOutline'])) {
    return collectTriageCandidates(snapshot as unknown as UnifiedSnapshot).map((candidate) => ({
      kind: candidate.kind,
      selector: candidate.selector,
      text: candidate.text,
      ...(candidate.fileName === undefined ? {} : { fileName: candidate.fileName }),
      neighbours: candidate.neighbours,
    }));
  }
  const events = Array.isArray(parsed) ? parsed : root?.['events'];
  if (Array.isArray(events)) {
    return candidatesFromEvents(events);
  }
  throw new Error(
    `cannot read triage candidates from ${path}: expected a scan report snapshot or a ScanEvent stream`,
  );
}

function stateFor(candidate: TriageCandidateLite): Record<string, string> {
  return candidate.kind === 'image'
    ? {
        kind: 'image',
        alt: candidate.text,
        fileName: candidate.fileName ?? '',
        neighbouringText: candidate.neighbours,
      }
    : {
        kind: 'link',
        text: candidate.text,
        neighbouringText: candidate.neighbours,
      };
}

async function judgeCandidate(
  provider: TriageProvider,
  candidate: TriageCandidateLite,
  judged: JudgedEntry[],
  unevaluated: UnevaluatedEntry[],
): Promise<boolean> {
  let result: TriageResult;
  try {
    result = await provider.evaluate({
      state: stateFor(candidate),
      questions: {
        q: {
          type: 'noul',
          instructions: triageInstructionsFor(candidate.kind),
          criteria: triageCriteriaFor(candidate.kind),
        },
      },
    });
  } catch (error) {
    unevaluated.push({
      selector: candidate.selector,
      kind: candidate.kind,
      reason: 'network-error',
      detail: error instanceof Error ? error.message : String(error),
    });
    return false;
  }
  if (result.status === 'unevaluated') {
    unevaluated.push({
      selector: candidate.selector,
      kind: candidate.kind,
      reason: result.reason,
      ...(result.detail === undefined ? {} : { detail: result.detail }),
    });
    return false;
  }
  const answer = result.answers['q'];
  if (answer === undefined || answer.type !== 'noul') {
    unevaluated.push({
      selector: candidate.selector,
      kind: candidate.kind,
      reason: 'bad-response',
      detail: 'provider answered without a noul for q',
    });
    return false;
  }
  if (answer.noul < TRIAGE_DESCRIBES_THRESHOLD) {
    judged.push({
      selector: candidate.selector,
      kind: candidate.kind,
      text: candidate.text,
      probability: answer.noul,
    });
  }
  return true;
}

interface LoadedCandidates {
  headCandidates: TriageCandidateLite[];
  baseCandidates: TriageCandidateLite[];
}

function checkDiffTriageOptions(
  options: DiffTriageOptions,
  stderr: NodeJS.WritableStream,
): ExitCode | undefined {
  if (options.triage !== undefined && !TRIAGE_KINDS.includes(options.triage)) {
    emitError(
      new CliError('E_INVALID_OPTION', `Unknown --provider value: ${options.triage}`, {
        allowed: [...TRIAGE_KINDS],
      }),
      stderr,
    );
    return EXIT_INVALID_ARGS;
  }
  if (options.triage === 'generic' && !options.triageModel) {
    emitError(
      new CliError('E_INVALID_OPTION', '--provider generic requires --model <name>'),
      stderr,
    );
    return EXIT_INVALID_ARGS;
  }
  return undefined;
}

function selectTriageProvider(
  options: DiffTriageOptions,
  stderr: NodeJS.WritableStream,
  providerOverride?: TriageProvider,
): TriageProvider | undefined {
  const apiKey = options.triageApiKey ?? process.env.ARIADA_TRIAGE_API_KEY;
  const provider =
    providerOverride ??
    buildTriageProvider({
      ...(options.triage === undefined ? {} : { triage: options.triage }),
      ...(options.triageBaseUrl === undefined ? {} : { triageBaseUrl: options.triageBaseUrl }),
      ...(options.triageModel === undefined ? {} : { triageModel: options.triageModel }),
      ...(apiKey === undefined ? {} : { triageApiKey: apiKey }),
    });
  if (provider === undefined) {
    emitError(
      new CliError('E_INVALID_OPTION', 'Missing required option: --provider <name>'),
      stderr,
    );
    return undefined;
  }
  return provider;
}

async function loadHeadAndBaseCandidates(
  options: DiffTriageOptions,
  stderr: NodeJS.WritableStream,
): Promise<LoadedCandidates | undefined> {
  let headCandidates: TriageCandidateLite[];
  let baseCandidates: TriageCandidateLite[];
  try {
    headCandidates = await loadCandidates(options.head);
    baseCandidates = await loadCandidates(options.base);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitError(new CliError('E_INTERNAL', message), stderr);
    return undefined;
  }
  return { headCandidates, baseCandidates };
}

async function judgeFreshCandidates(
  provider: TriageProvider,
  loaded: LoadedCandidates,
): Promise<DiffTriageReport> {
  const baseIdentities = new Set(loaded.baseCandidates.map(identityOf));
  const fresh = loaded.headCandidates.filter((candidate) => !baseIdentities.has(identityOf(candidate)));
  const bytesBefore = provider.trafficStats?.().bytesSent ?? 0;
  const judged: JudgedEntry[] = [];
  const unevaluated: UnevaluatedEntry[] = [];
  let evaluated = 0;
  for (const candidate of fresh) {
    if (await judgeCandidate(provider, candidate, judged, unevaluated)) {
      evaluated += 1;
    }
  }
  const bytesAfter = provider.trafficStats?.().bytesSent;
  return {
    provider: provider.id,
    host: provider.endpointHost ?? provider.id,
    bytesSent: bytesAfter === undefined ? 0 : bytesAfter - bytesBefore,
    evaluated,
    judgedNotMeaningful: judged,
    unevaluated,
  };
}

async function writeTriageReport(
  options: DiffTriageOptions,
  report: DiffTriageReport,
  stdout: NodeJS.WritableStream,
  stderr: NodeJS.WritableStream,
): Promise<ExitCode> {
  if (options.out !== undefined) {
    try {
      await writeFile(options.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      emitError(new CliError('E_OUTPUT_WRITE', message, { out: options.out }), stderr);
      return EXIT_RUNTIME_ERROR;
    }
  } else {
    stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
  stdout.write(
    `triage: ${report.provider} -> ${report.host}, ${report.bytesSent} bytes sent, ${report.evaluated} evaluated, ${report.judgedNotMeaningful.length} not meaningful, ${report.unevaluated.length} unevaluated\n`,
  );
  return EXIT_OK;
}

/**
 * Judge the texts of elements that are new (or changed) in head
 * versus base: images with alt text and named links whose text is
 * not in the base scan under the same identity. Advisory only —
 * the diff gate verdict is unchanged; the report is written for
 * the PR comment. A provider override may be injected by tests.
 */
export async function runDiffTriage(
  options: DiffTriageOptions,
  stdout: NodeJS.WritableStream = process.stdout,
  stderr: NodeJS.WritableStream = process.stderr,
  providerOverride?: TriageProvider,
): Promise<ExitCode> {
  const optionError = checkDiffTriageOptions(options, stderr);
  if (optionError !== undefined) return optionError;

  const provider = selectTriageProvider(options, stderr, providerOverride);
  if (provider === undefined) return EXIT_INVALID_ARGS;

  const loaded = await loadHeadAndBaseCandidates(options, stderr);
  if (loaded === undefined) return EXIT_RUNTIME_ERROR;

  const report = await judgeFreshCandidates(provider, loaded);

  return writeTriageReport(options, report, stdout, stderr);
}
