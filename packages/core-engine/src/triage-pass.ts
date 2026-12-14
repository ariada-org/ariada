// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import type {
  TriageProvider,
  TriageResult,
  UnevaluatedReason,
} from '@ariada-org/semantic-triage';

import { fingerprintAsync } from './fingerprint.js';
import type {
  Finding,
  RegulatoryRef,
  TriageReportSection,
  TriageUnevaluatedEntry,
  UnifiedReport,
  UnifiedSnapshot,
} from './types.js';

/**
 * Optional post-scan semantic triage pass.
 *
 * Automated rules cannot tell whether alt text or link text actually
 * describes its target — `alt="image"` passes image-alt and says
 * nothing to a screen-reader user. When a calibrated provider is
 * supplied, each image with non-empty alt text and each named link is
 * asked (noul: does this text describe its purpose?). Below-threshold
 * answers become needs-review findings carrying the probability;
 * unanswered elements are listed in the report's triage section with
 * the reason. Off by default: without a provider nothing here runs.
 */

/** Below this P(describes), an element is emitted as needs-review. */
export const TRIAGE_DESCRIBES_THRESHOLD = 0.6

/**
 * Ordered urgency levels for finding scores, lowest first. The
 * expected level (0..4) lands on Finding.triageScore; higher means
 * fix sooner. "Fix first" is the top level, "cosmetic" the bottom.
 */
export const TRIAGE_SCORE_LEVELS: readonly string[] = [
  'cosmetic',
  'minor inconvenience',
  'should fix',
  'important',
  'fix first',
]

export const ALT_TEXT_MEANING_RULE_ID = 'a11y:alt-text-meaning'
export const LINK_TEXT_MEANING_RULE_ID = 'a11y:link-text-meaning'

export const TRIAGE_RULE_IDS: ReadonlySet<string> = new Set([
  ALT_TEXT_MEANING_RULE_ID,
  LINK_TEXT_MEANING_RULE_ID,
])

const NEIGHBOUR_CHAR_LIMIT = 200
const MESSAGE_TEXT_LIMIT = 80

export interface TriageCandidate {
  kind: 'image' | 'link'
  selector: string
  backendNodeId?: number
  /** Alt text for images, accessible name for links. */
  text: string
  fileName?: string
  neighbours: string
}

interface OrderedAccessibleName {
  backendNodeId?: number
  name: string
}

function orderedAccessibleNames(snapshot: UnifiedSnapshot): OrderedAccessibleName[] {
  const ordered: OrderedAccessibleName[] = []
  for (const node of snapshot.axTree) {
    const rawName = node.name?.value
    if (typeof rawName !== 'string' || rawName.trim() === '') continue
    ordered.push({
      ...(node.backendDOMNodeId === undefined ? {} : { backendNodeId: node.backendDOMNodeId }),
      name: rawName.trim(),
    })
  }
  return ordered
}

function neighboursFor(
  ordered: readonly OrderedAccessibleName[],
  backendNodeId: number | undefined,
): string {
  if (backendNodeId === undefined) return ''
  const index = ordered.findIndex((entry) => entry.backendNodeId === backendNodeId)
  if (index < 0) return ''
  const window = ordered.slice(Math.max(0, index - 6), index + 7)
  return window
    .map((entry) => entry.name)
    .join(' ')
    .slice(0, NEIGHBOUR_CHAR_LIMIT)
}

function fileNameOf(source: string | undefined): string | undefined {
  if (source === undefined || source === '') return undefined
  const withoutQuery = source.split('?')[0] ?? source
  const base = withoutQuery.split('/').pop()
  return base === undefined || base === '' ? undefined : base
}

function accessibleNameByBackend(snapshot: UnifiedSnapshot): Map<number, string> {
  const byBackend = new Map<number, string>()
  for (const node of snapshot.axTree) {
    const rawName = node.name?.value
    if (node.backendDOMNodeId !== undefined && typeof rawName === 'string' && rawName.trim() !== '') {
      byBackend.set(node.backendDOMNodeId, rawName.trim())
    }
  }
  return byBackend
}

type OutlineEntry = UnifiedSnapshot['domOutline'][number]

function imageCandidate(
  element: OutlineEntry,
  ordered: readonly OrderedAccessibleName[],
): TriageCandidate | null {
  const attributes = element.attributes ?? {}
  const alt = attributes['alt']?.trim()
  if (!alt) return null
  const fileName = fileNameOf(attributes['src'])
  return {
    kind: 'image',
    selector: element.selector,
    ...(element.backendNodeId === undefined ? {} : { backendNodeId: element.backendNodeId }),
    text: alt,
    ...(fileName === undefined ? {} : { fileName }),
    neighbours: neighboursFor(ordered, element.backendNodeId),
  }
}

function linkCandidate(
  element: OutlineEntry,
  ordered: readonly OrderedAccessibleName[],
  byBackend: ReadonlyMap<number, string>,
): TriageCandidate | null {
  const attributes = element.attributes ?? {}
  if (attributes['href'] === undefined) return null
  const labelledBy = attributes['aria-label']?.trim()
  const fromTree =
    element.backendNodeId === undefined ? undefined : byBackend.get(element.backendNodeId)
  const text = labelledBy ? labelledBy : (fromTree ?? '')
  if (!text) return null
  return {
    kind: 'link',
    selector: element.selector,
    ...(element.backendNodeId === undefined ? {} : { backendNodeId: element.backendNodeId }),
    text,
    neighbours: neighboursFor(ordered, element.backendNodeId),
  }
}

/** Elements worth asking about: images with alt text, links with a name. */
export function collectTriageCandidates(snapshot: UnifiedSnapshot): TriageCandidate[] {
  const ordered = orderedAccessibleNames(snapshot)
  const byBackend = accessibleNameByBackend(snapshot)
  const candidates: TriageCandidate[] = []
  for (const element of snapshot.domOutline) {
    const nodeName = element.nodeName.toUpperCase()
    const candidate =
      nodeName === 'IMG'
        ? imageCandidate(element, ordered)
        : nodeName === 'A'
          ? linkCandidate(element, ordered, byBackend)
          : null
    if (candidate !== null) {
      candidates.push(candidate)
    }
  }
  return candidates
}

/** The noul instruction asked for one candidate kind. Shared with diff triage. */
export function triageInstructionsFor(kind: TriageCandidate['kind']): string {
  return kind === 'image'
    ? "Does this alternative text describe the image's content or purpose for a screen-reader user?"
    : "Does this link text describe the link's purpose or destination?"
}

/** The noul criteria for one candidate kind. Shared with diff triage. */
export function triageCriteriaFor(kind: TriageCandidate['kind']): { true: string; false: string } {
  return kind === 'image'
    ? {
        true: 'The alt text describes the image content or purpose',
        false: 'The alt text is a file name or a vague word like image, logo or picture, or otherwise says nothing about the content',
      }
    : {
        true: 'The link text describes the destination or purpose',
        false: 'The link text is vague (click here, read more, more) or does not say where the link goes',
      }
}

function stateFor(candidate: TriageCandidate): Record<string, string> {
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
      }
}

function truncate(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 3)}...` : text
}

function ruleIdFor(candidate: TriageCandidate): string {
  return candidate.kind === 'image' ? ALT_TEXT_MEANING_RULE_ID : LINK_TEXT_MEANING_RULE_ID
}

function regulatoryFor(candidate: TriageCandidate): RegulatoryRef[] {
  return candidate.kind === 'image'
    ? [
        { framework: 'WCAG', code: '1.1.1' },
        { framework: 'EN 301 549', code: '9.1.1.1' },
      ]
    : [
        { framework: 'WCAG', code: '2.4.4' },
        { framework: 'EN 301 549', code: '9.2.4.4' },
      ]
}

async function buildFinding(
  report: UnifiedReport,
  candidate: TriageCandidate,
  probabilityDescribes: number,
): Promise<Finding> {
  const ruleId = ruleIdFor(candidate)
  const criterion = candidate.kind === 'image' ? '1.1.1' : '2.4.4'
  const shown = truncate(candidate.text, MESSAGE_TEXT_LIMIT)
  const message =
    candidate.kind === 'image'
      ? `Alternative text may not describe the image: "${shown}" (classifier probability it describes: ${probabilityDescribes.toFixed(2)})`
      : `Link text may not describe its purpose: "${shown}" (classifier probability it does: ${probabilityDescribes.toFixed(2)})`
  return {
    id: `${ruleId}-${candidate.selector}`,
    scanId: report.scanId,
    domain: 'accessibility',
    ruleId,
    severity: 'moderate',
    element: {
      selector: candidate.selector,
      name: candidate.text,
      ...(candidate.backendNodeId === undefined ? {} : { backendNodeId: candidate.backendNodeId }),
    },
    message,
    criterion,
    wcagMapping: [criterion],
    regulatoryMapping: regulatoryFor(candidate),
    fingerprint: await fingerprintAsync({ ruleId, selector: candidate.selector }),
    confidence: 1 - probabilityDescribes,
    needsReview: true,
  }
}

const SCORE_INSTRUCTIONS =
  "Rate how urgently this accessibility finding should be fixed, considering the element's role and visible context."

/**
 * Score every pre-existing accessibility finding with the provider
 * (per-finding score question). Mutates findings in place via
 * triageScore; failures land in the unevaluated list, never throw.
 */
async function scoreFindingList(
  report: UnifiedReport,
  provider: TriageProvider,
  targets: readonly Finding[],
  unevaluated: TriageUnevaluatedEntry[],
  concurrency: number,
): Promise<{ scored: number; estimate: number }> {
  const ordered = orderedAccessibleNames(report.snapshot)
  let scored = 0
  let estimate = 0
  const scoreOne = async (finding: Finding): Promise<void> => {
    const state = {
      ruleId: finding.ruleId,
      message: finding.message,
      severity: finding.severity,
      criterion: finding.criterion ?? '',
      role: finding.element.role ?? '',
      elementName: finding.element.name ?? '',
      neighbouringText: neighboursFor(ordered, finding.element.backendNodeId),
    }
    const question = {
      type: 'score' as const,
      instructions: SCORE_INSTRUCTIONS,
      criteria: [...TRIAGE_SCORE_LEVELS],
    }
    estimate += JSON.stringify({ state, questions: { q: question } }).length
    let result: TriageResult
    try {
      result = await provider.evaluate({ state, questions: { q: question } })
    } catch (error) {
      unevaluated.push({
        selector: finding.element.selector,
        ruleId: finding.ruleId,
        reason: 'network-error' satisfies UnevaluatedReason,
        detail: error instanceof Error ? error.message : String(error),
      })
      return
    }
    if (result.status === 'unevaluated') {
      unevaluated.push({
        selector: finding.element.selector,
        ruleId: finding.ruleId,
        reason: result.reason,
        ...(result.detail === undefined ? {} : { detail: result.detail }),
      })
      return
    }
    const answer = result.answers['q']
    if (answer === undefined || answer.type !== 'score') {
      unevaluated.push({
        selector: finding.element.selector,
        ruleId: finding.ruleId,
        reason: 'bad-response',
        detail: 'provider answered without a score for q',
      })
      return
    }
    finding.triageScore = answer.score
    scored += 1
  }
  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < targets.length) {
      const finding = targets[cursor]
      cursor += 1
      if (finding !== undefined) {
        await scoreOne(finding)
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  return { scored, estimate }
}

export interface TriagePassOptions {
  /** P(describes) below which a needs-review finding is emitted. Default 0.6. */
  threshold?: number
  /** Concurrent provider calls. Default 4. */
  concurrency?: number
}

/**
 * Run the triage pass over a finished report and append its findings
 * under the accessibility domain. The report is mutated and returned.
 * Provider failures never throw out of here: each element lands either
 * as a finding, as judged-and-clear, or in the unevaluated list.
 */
export async function applyTriagePass(
  report: UnifiedReport,
  provider: TriageProvider,
  options: TriagePassOptions = {},
): Promise<UnifiedReport> {
  const threshold = options.threshold ?? TRIAGE_DESCRIBES_THRESHOLD
  const concurrency = Math.max(1, options.concurrency ?? 4)
  const candidates = collectTriageCandidates(report.snapshot)
  const preExisting = [...(report.findings['accessibility'] ?? [])]
  const bytesBefore = provider.trafficStats?.().bytesSent ?? 0
  let estimate = 0
  let evaluated = 0
  const findings: Finding[] = []
  const unevaluated: TriageUnevaluatedEntry[] = []

  const judgeOne = async (candidate: TriageCandidate): Promise<void> => {
    const state = stateFor(candidate)
    const question = {
      type: 'noul' as const,
      instructions: triageInstructionsFor(candidate.kind),
      criteria: triageCriteriaFor(candidate.kind),
    }
    estimate += JSON.stringify({ state, questions: { q: question } }).length
    let result: TriageResult
    try {
      result = await provider.evaluate({ state, questions: { q: question } })
    } catch (error) {
      unevaluated.push({
        selector: candidate.selector,
        ruleId: ruleIdFor(candidate),
        reason: 'network-error' satisfies UnevaluatedReason,
        detail: error instanceof Error ? error.message : String(error),
      })
      return
    }
    if (result.status === 'unevaluated') {
      unevaluated.push({
        selector: candidate.selector,
        ruleId: ruleIdFor(candidate),
        reason: result.reason,
        ...(result.detail === undefined ? {} : { detail: result.detail }),
      })
      return
    }
    const answer = result.answers['q']
    if (answer === undefined || answer.type !== 'noul') {
      unevaluated.push({
        selector: candidate.selector,
        ruleId: ruleIdFor(candidate),
        reason: 'bad-response',
        detail: 'provider answered without a noul for q',
      })
      return
    }
    evaluated += 1
    if (answer.noul < threshold) {
      findings.push(await buildFinding(report, candidate, answer.noul))
    }
  }

  let cursor = 0
  const worker = async (): Promise<void> => {
    while (cursor < candidates.length) {
      const candidate = candidates[cursor]
      cursor += 1
      if (candidate !== undefined) {
        await judgeOne(candidate)
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))

  const scoring = await scoreFindingList(report, provider, preExisting, unevaluated, concurrency)
  estimate += scoring.estimate

  findings.sort((a, b) => a.element.selector.localeCompare(b.element.selector))
  const existing = report.findings['accessibility'] ?? []
  report.findings['accessibility'] = [...existing, ...findings]

  const bytesAfter = provider.trafficStats?.().bytesSent
  const section: TriageReportSection = {
    provider: provider.id,
    host: provider.endpointHost ?? provider.id,
    bytesSent: bytesAfter === undefined ? estimate : bytesAfter - bytesBefore,
    evaluated,
    scored: scoring.scored,
    unevaluated,
  }
  report.triage = section
  return report
}
