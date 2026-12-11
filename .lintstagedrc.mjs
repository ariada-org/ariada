// lint-staged configuration
//
// CONCURRENCY ASSUMPTION (BLOCKING)
// ---------------------------------
// lint-staged 15.x reads the staged set via `git diff --cached --raw -z`
// at startup; there is NO supported flag to scope it to "only the paths
// this commit's caller passed to `git add`". The git index is shared
// global state across all processes in the repo.
//
// When N parallel background agents each `git add <paths> && git commit`,
// the index becomes the UNION of every agent's staged paths by the time
// any one agent's pre-commit fires. lint-staged then runs eslint on the
// union and re-stages it; the parent `git commit` (with no path arg)
// commits the entire index. Result: cross-agent file bleed-through.
//
// (Observed 2026-05-06: commit c3d438ec — feat(modules): C/H/K extended
// pages — bundled 9 files instead of 3, capturing 6 sibling-agent files.)
//
// MITIGATION (two layers; both required for full protection)
//   Layer 1 — `.husky/pre-commit` wraps `pnpm exec lint-staged` in a
//             mkdir-based mutex so concurrent pre-commits serialize.
//   Layer 2 — Concurrent agents MUST bracket their entire
//             `git add → git commit -- <paths>` sequence with
//             `scripts/git-commit-mutex.sh` (single-process critical
//             section spanning add+commit). Layer 1 alone cannot prevent
//             interleaved `git add` calls polluting the index.
//
// LINT RULES — DO NOT CHANGE without separate review.
//   - eslint --fix --max-warnings=0 --no-warn-ignored : enforce zero
//     warnings policy and silence "ignored file" noise (eslint 9 flat
//     config emits a warning when given an ignored path; lint-staged
//     can pass paths that match patterns inside ignores, hence the flag).
//   - prettier --write : format the docs/data files per repo style.
//
// To inspect what lint-staged sees at any moment:
//   pnpm exec lint-staged --debug --dry-run

// Patent-coverage audit (v0.4, 2026-05-14)
// -----------------------------------------
// When any staged file under `apps/*/src/**` matches `.astro`, `.mdx`,
// or `.html`, run the deterministic patent-coverage audit. The audit
// is global (it walks the entire workspace), not per-file — so we run
// it once with the standard scope. lint-staged invokes the function
// for the matching set; we ignore the actual paths and run the global
// audit because A-12 requires checking middleware presence across the
// whole workspace (a single new leak file in a previously-clean site
// must trip the audit even if only one file is staged).
//
// Source-of-truth: the content-audit-legal skill (v0.4 §Group D-bis step 2).
// The published tree does not always carry the audit script (a clone of the
// public repository has the hook and not the script). A missing script then
// skips the audit instead of failing every commit with an error nobody can
// act on; continuous integration runs the checks on the pull request.
const auditScript = 'scripts/audit-patent-coverage.sh';
const runAudit = (args = '') =>
  `bash -c 'if [ -f ${auditScript} ]; then bash ${auditScript} ${args}; else echo "skip: ${auditScript} is not in this checkout"; fi'`;
const patentCoverageAudit = () => runAudit();

// Forbidden-token audit (A-16) on staged files (vocab leak prevention)
// ---------------------------------------------------------------------
// Catches internal-vocabulary leaks BEFORE they land in any file destined
// for public OSS. Runs in --staged mode so it scans only the git index,
// not the full workspace — keeps the hook fast AND doesn't trip on legacy
// leaks the current commit did not introduce.
//
// Pattern coverage:
//   - shell scripts (.sh) — where vocab leaks tend to slip through
//     because lint-staged has no eslint step for them
//   - husky hook files (no extension) — same reasoning
//   - markdown / yaml / json — same reasoning as above
//
// Source-of-truth: scripts/audit-patent-coverage.sh A-16 + the project
// oss-docs-discipline rule (§2 forbidden tokens, §A-16 gate).
const forbiddenTokensAudit = () => runAudit('--staged');

export default {
  '*.{ts,tsx,mjs,cjs,js,astro}': ['eslint --fix --max-warnings=0 --no-warn-ignored'],
  '*.{json,md,yml,yaml,css}': ['prettier --write'],
  'apps/*/src/**/*.{astro,mdx,html}': [patentCoverageAudit],
  '{.husky/**,scripts/**/*.{sh,mjs,js},**/*.{md,yml,yaml}}': [forbiddenTokensAudit],
}
