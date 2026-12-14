// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { createHash } from 'node:crypto';

import type {
  ContentFinding,
  ContentGateDecision,
  ContentProfile,
  GateResult,
  PolicyAction,
  RulePack,
  SemanticEvaluator,
  SemanticHit,
  SemanticRequest,
  UnevaluatedRule,
} from './types.js';
import { SemanticUnevaluatedError } from './unevaluated-error.js';

/**
 * Content-span fingerprint: a stable hash of (ruleId, normalized matched text).
 * Deliberately excludes the line number so the same leak at a different position
 * fingerprints identically — that is what lets the reverter baseline answer
 * "did this exact forbidden span reappear?" across deployments.
 */
export function contentFingerprint(ruleId: string, matchedText: string): string {
  const norm = matchedText.trim().toLowerCase();
  return createHash('sha256').update(`${ruleId}\0${norm}`).digest('hex').slice(0, 16);
}

/** Resolve the composed, de-duplicated rule list for a profile. */
function resolveRules(profile: ContentProfile, packs: RulePack[]): RulePack['rules'] {
  const byId = new Map(packs.map((p) => [p.id, p]));
  const rules: RulePack['rules'] = [];
  const seen = new Set<string>();
  for (const packId of profile.packs) {
    const pack = byId.get(packId);
    if (!pack) continue; // a missing pack contributes nothing
    for (const rule of pack.rules) {
      const key = `${packId}:${rule.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rules.push({ ...rule, id: `${packId}:${rule.id}` });
    }
  }
  return rules;
}

function isAllowlisted(matched: string, allowlist: string[] | undefined): boolean {
  if (!allowlist || allowlist.length === 0) return false;
  const lower = matched.trim().toLowerCase();
  return allowlist.some((a) => a.trim().toLowerCase() === lower);
}

type RuleWithComposedId = RulePack['rules'][number];

/**
 * Characters that make up a base64 payload (standard `+/=` or the base64url
 * `-_` variant) or a hex digest. Used only to measure how much encoded-looking
 * content sits directly against a secret-shaped match — not to validate real
 * encoding.
 */
const ENCODED_RUN_CHARS = /[A-Za-z0-9+/=_-]/;

/**
 * How many encoded-alphabet characters may sit directly against a
 * secret-shaped match before the match is treated as incidental noise inside
 * a larger blob rather than a real credential. A genuine token is bounded by
 * a quote, space, or other non-encoded separator on both sides — an
 * environment-variable prefix like `AWS_ACCESS_KEY_ID=` adds at most a few
 * dozen characters. A token that happens to appear inside an inline
 * `data:image/...;base64,` screenshot payload or a long hash sits inside a
 * run that is orders of magnitude longer on at least one side.
 */
const ENCODED_RUN_NOISE_THRESHOLD = 64;

/**
 * True when the match sits embedded inside a long run of base64/hex-alphabet
 * characters rather than being an (approximately) self-contained token.
 * Checked independently on each side of the match: a base64 image payload
 * extends the run for thousands of characters on one or both sides of any
 * incidental secret-shaped substring, while a real standalone credential does
 * not.
 */
function isEmbeddedInEncodedRun(line: string, matchStart: number, matchEnd: number): boolean {
  let before = 0;
  for (let i = matchStart - 1; i >= 0 && ENCODED_RUN_CHARS.test(line[i] ?? ''); i--) before++;
  let after = 0;
  for (let i = matchEnd; i < line.length && ENCODED_RUN_CHARS.test(line[i] ?? ''); i++) after++;
  return before > ENCODED_RUN_NOISE_THRESHOLD || after > ENCODED_RUN_NOISE_THRESHOLD;
}

/** Collect findings for one regex source across all lines of content. */
function matchPattern(
  rule: RuleWithComposedId,
  src: string,
  lines: string[],
  allowlist: string[] | undefined,
): { findings: ContentFinding[]; allowlisted: number } {
  const findings: ContentFinding[] = [];
  let allowlisted = 0;
  let re: RegExp;
  try {
    re = new RegExp(src, 'gi');
  } catch {
    return { findings, allowlisted }; // malformed pattern ignored, never throws
  }
  const [packId = ''] = rule.id.split(':');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line)) !== null) {
      const matchedText = m[0];
      if (matchedText === '') {
        re.lastIndex++; // guard against zero-width infinite loop
        continue;
      }
      if (rule.category === 'secret' && isEmbeddedInEncodedRun(line, m.index, m.index + matchedText.length)) {
        continue; // secret-shaped noise inside a base64/hex blob, not a credential
      }
      if (isAllowlisted(matchedText, allowlist)) {
        allowlisted++;
        continue;
      }
      findings.push({
        ruleId: rule.id,
        packId,
        action: rule.action,
        category: rule.category,
        matchedText,
        line: i + 1,
        tier: 'deterministic',
        fingerprint: contentFingerprint(rule.id, matchedText),
      });
    }
  }
  return { findings, allowlisted };
}

/** Aggregate findings into a GateDecision (fail dominates warn dominates pass). */
function aggregate(
  profile: ContentProfile,
  findings: ContentFinding[],
  allowlisted: number,
  unevaluated: UnevaluatedRule[],
): ContentGateDecision {
  const counts = {
    fail: findings.filter((f) => f.action === 'fail').length,
    warn: findings.filter((f) => f.action === 'warn').length,
    info: findings.filter((f) => f.action === 'info').length,
    allowlisted,
  };
  const result: GateResult = counts.fail > 0 ? 'fail' : counts.warn > 0 ? 'warn' : 'pass';
  const decision: ContentGateDecision = {
    result,
    profileId: profile.id,
    surface: profile.surface,
    findings,
    counts,
  };
  if (unevaluated.length > 0) decision.unevaluated = unevaluated;
  return decision;
}

/**
 * Evaluate content against a profile (deterministic tier only). Tests each
 * rule's regex patterns against each line; collects findings, skipping
 * allow-listed matches; aggregates to a GateDecision. Prompt rules are skipped
 * here — call {@link evaluateContentAsync} with an evaluator to judge them.
 */
export function evaluateContent(
  content: string,
  profile: ContentProfile,
  packs: RulePack[],
): ContentGateDecision {
  const rules = resolveRules(profile, packs);
  const lines = content.split(/\r?\n/);
  const findings: ContentFinding[] = [];
  let allowlisted = 0;

  for (const rule of rules) {
    // Prompt-only rules run in the semantic tier (evaluateContentAsync), not here.
    if ((rule.prompt || rule.semantic) && rule.patterns.length === 0) continue;
    for (const src of rule.patterns) {
      const res = matchPattern(rule, src, lines, profile.allowlist);
      findings.push(...res.findings);
      allowlisted += res.allowlisted;
    }
  }

  return aggregate(profile, findings, allowlisted, []);
}

/**
 * Duck-typed interface for a budget-aware evaluator (e.g. the recursive
 * evaluator). Checked at runtime via `hasEvaluateWithBudget` to avoid a
 * circular import between evaluate.ts and recursive.ts.
 */
interface BudgetAwareEvaluator extends SemanticEvaluator {
  evaluateWithBudget(req: {
    content: string;
    rule: { id: string; prompt: string; category: string; action: PolicyAction };
  }): Promise<{
    hits: SemanticHit[];
    unevaluatedContent: string;
    unevaluatedReasons?: Array<{ reason: string; detail?: string }>;
  }>;
}

function hasBudgetAwareEvaluate(ev: SemanticEvaluator): ev is BudgetAwareEvaluator {
  return typeof (ev as unknown as Record<string, unknown>)['evaluateWithBudget'] === 'function';
}

/**
 * Evaluate content against a profile across BOTH tiers: the deterministic regex
 * pass plus the semantic pass over prompt rules, judged by the injected
 * {@link SemanticEvaluator}. Without an evaluator, prompt rules are reported as
 * `unevaluated` — a `pass` then means "deterministic-clean, semantic-unchecked",
 * never fully clean.
 *
 * When the injected evaluator is a `RecursiveEvaluator` (detected via
 * duck-typing), `evaluateWithBudget` is called instead of `evaluate` so that
 * budget exhaustion surfaces in the decision's `unevaluated` field rather than
 * being silently dropped.
 */
export async function evaluateContentAsync(
  content: string,
  profile: ContentProfile,
  packs: RulePack[],
  evaluator?: SemanticEvaluator,
): Promise<ContentGateDecision> {
  const base = evaluateContent(content, profile, packs);
  const findings: ContentFinding[] = [...base.findings];
  let allowlisted = base.counts.allowlisted;
  const unevaluated: UnevaluatedRule[] = [];

  for (const rule of resolveRules(profile, packs)) {
    if (!rule.prompt) continue;
    if (!evaluator) {
      unevaluated.push({ ruleId: rule.id, prompt: rule.prompt, reason: 'no semantic evaluator injected' });
      continue;
    }

    const req = {
      content,
      rule: { id: rule.id, prompt: rule.prompt, category: rule.category, action: rule.action },
    };
    const [packId = ''] = rule.id.split(':');

    for (const hit of await semanticHits(evaluator, req, rule.id, rule.prompt, unevaluated)) {
      if (hit.matchedText === '') continue;
      if (isAllowlisted(hit.matchedText, profile.allowlist)) {
        allowlisted++;
        continue;
      }
      findings.push(semanticFinding(rule, packId, hit));
    }
  }

  return aggregate(profile, findings, allowlisted, unevaluated);
}

/**
 * Ask the evaluator for one rule's hits, and record what it could not reach.
 *
 * The budget-aware evaluator is the one that can run out mid-input, and the
 * whole point of preferring it is that running out becomes a line in
 * `unevaluated` rather than a shorter list of findings. A partial pass that
 * reported only its hits would be indistinguishable from a clean one, which is
 * the failure this path exists to prevent.
 */
function formatClassifierUnevaluated(reason: string, detail: string | undefined): string {
  return detail === undefined
    ? `classifier unevaluated (${reason})`
    : `classifier unevaluated (${reason}): ${detail}`;
}

async function semanticHits(
  evaluator: SemanticEvaluator,
  req: SemanticRequest,
  ruleId: string,
  prompt: string,
  unevaluated: UnevaluatedRule[],
): Promise<SemanticHit[]> {
  if (!hasBudgetAwareEvaluate(evaluator)) {
    try {
      return await evaluator.evaluate(req);
    } catch (error) {
      if (error instanceof SemanticUnevaluatedError) {
        unevaluated.push({
          ruleId,
          prompt,
          reason: formatClassifierUnevaluated(error.reason, error.detail),
        });
        return [];
      }
      throw error;
    }
  }
  const result = await evaluator.evaluateWithBudget(req);
  if (result.unevaluatedContent.length > 0) {
    unevaluated.push({
      ruleId,
      prompt,
      reason: `budget exhausted — ${result.unevaluatedContent.length} chars not evaluated`,
    });
  }
  if (result.unevaluatedReasons !== undefined) {
    const seen = new Set<string>();
    for (const entry of result.unevaluatedReasons) {
      const key = `${entry.reason}|${entry.detail ?? ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unevaluated.push({
        ruleId,
        prompt,
        reason: formatClassifierUnevaluated(entry.reason, entry.detail),
      });
    }
  }
  return result.hits;
}

/** One hit as a finding. The reason is set only when the evaluator gave one. */
function semanticFinding(
  rule: RuleWithComposedId,
  packId: string,
  hit: SemanticHit,
): ContentFinding {
  const finding: ContentFinding = {
    ruleId: rule.id,
    packId,
    action: rule.action,
    category: rule.category,
    matchedText: hit.matchedText,
    line: hit.line,
    tier: 'semantic',
    fingerprint: contentFingerprint(rule.id, hit.matchedText),
  };
  if (hit.reason !== undefined) finding.reason = hit.reason;
  return finding;
}

/**
 * Build a content profile from a single natural-language prompt — the shape the
 * dashboard produces when a client types a custom filter instruction. Returns a
 * one-rule semantic pack (no regex; the prompt IS the filter) and a profile that
 * selects it. Judge the result with {@link evaluateContentAsync} + an evaluator.
 */
export function promptProfile(
  id: string,
  surface: string,
  prompt: string,
): { profile: ContentProfile; pack: RulePack } {
  const packId = `prompt-${id}`;
  const pack: RulePack = {
    id: packId,
    description: `Prompt-authored content policy for ${id}`,
    rules: [
      {
        id: 'instruction',
        description: prompt,
        action: 'fail',
        category: 'prompt-policy',
        patterns: [],
        prompt,
      },
    ],
  };
  const profile: ContentProfile = { id, surface, packs: [packId] };
  return { profile, pack };
}
