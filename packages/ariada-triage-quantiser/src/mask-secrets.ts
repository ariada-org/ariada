// SPDX-License-Identifier: EUPL-1.2

/**
 * Secret-shaped string masking for classifier quanta. Anything that
 * looks like a credential is replaced before a quantum leaves the
 * process. The pattern list is deliberately specific (provider key
 * formats, JWTs, bearer tokens, key=value assignments, private key
 * blocks) rather than a generic long-token sweep, which would
 * mangle legitimate identifiers.
 */

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  {
    pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
    replacement: "[secret]",
  },
  { pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{8,}\b/g, replacement: "[secret]" },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, replacement: "[secret]" },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, replacement: "[secret]" },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replacement: "[secret]" },
  { pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g, replacement: "[secret]" },
  { pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, replacement: "[secret]" },
  {
    pattern: /\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
    replacement: "[secret]",
  },
  { pattern: /(\bBearer\s+)[A-Za-z0-9._-]{10,}/gi, replacement: "$1[secret]" },
  {
    pattern:
      /((?:api[_-]?key|apikey|access[_-]?key|secret|password|passwd|pwd|token)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
    replacement: "$1[secret]",
  },
]

/** Replace every secret-shaped string in `text` with `[secret]`. */
export function maskSecrets(text: string): string {
  let masked = text
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    masked = masked.replace(pattern, replacement)
  }
  return masked
}

/** True when `text` still contains a secret-shaped string. */
export function containsSecretShape(text: string): boolean {
  // The [secret] placeholder itself must not self-trigger the
  // assignment pattern on a second pass.
  const stripped = text.replaceAll("[secret]", "")
  for (const { pattern } of SECRET_PATTERNS) {
    const probe = new RegExp(pattern.source, pattern.flags)
    if (probe.test(stripped)) return true
  }
  return false
}
