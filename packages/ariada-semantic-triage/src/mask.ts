// SPDX-License-Identifier: EUPL-1.2
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.
import type { JsonValue, NoulCriteria, Question, TriageState } from "./types.js"

/**
 * Privacy masking applied to everything that leaves the process:
 * e-mail addresses and phone numbers in state, instructions and
 * criteria descriptions are replaced before any HTTP request is
 * built. HTTP providers call these helpers; the fixture provider
 * does not mask (nothing leaves the process there).
 */

const PHONE_INTERNATIONAL = /\+\d{1,3}(?:[\s.-]\(?\d{2,4}\)?){2,4}/g
const PHONE_LOCAL = /(?:\(\d{2,4}\)|\b\d{2,4}\b)(?:[\s.-]\d{2,4}){2,3}\b/g
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}$/

function digitCount(text: string): number {
  return text.replace(/\D/g, "").length
}

function maskPhones(text: string): string {
  const masked = text
    .replace(PHONE_INTERNATIONAL, (match) => {
      const digits = digitCount(match)
      return digits >= 7 && digits <= 15 && !DATE_LIKE.test(match) ? "[phone]" : match
    })
    .replace(PHONE_LOCAL, (match) => {
      const digits = digitCount(match)
      return digits >= 7 && digits <= 15 && !DATE_LIKE.test(match) ? "[phone]" : match
    })
  return masked
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57
}

function isEmailLocalCode(code: number): boolean {
  return (
    isAsciiLetter(code) ||
    isAsciiDigit(code) ||
    code === 46 ||
    code === 95 ||
    code === 37 ||
    code === 43 ||
    code === 45
  )
}

function isEmailDomainCode(code: number): boolean {
  return isAsciiLetter(code) || isAsciiDigit(code) || code === 46 || code === 45
}

// End index of the domain match after "@", or -1 when there is none. The
// rightmost dot followed by at least two letters wins (the last dot whenever
// it qualifies), and the match ends at the end of that letter run — exactly
// what the former greedy regex matched, in one linear pass.
function emailDomainEnd(text: string, domainStart: number): number {
  let domainEnd = domainStart
  while (domainEnd < text.length && isEmailDomainCode(text.charCodeAt(domainEnd))) {
    domainEnd++
  }
  for (let dot = domainEnd - 1; dot > domainStart; dot--) {
    if (text.charCodeAt(dot) !== 46) continue
    if (!isAsciiLetter(text.charCodeAt(dot + 1)) || !isAsciiLetter(text.charCodeAt(dot + 2))) {
      continue
    }
    let end = dot + 3
    while (end < text.length && isAsciiLetter(text.charCodeAt(end))) end++
    return end
  }
  return -1
}

// Linear replacement for the former e-mail regex: find "@", expand left over
// local-part characters and right over domain characters, emit "[email]".
function maskEmails(text: string): string {
  const parts: string[] = []
  let copiedUpTo = 0
  let searchFrom = 0
  while (searchFrom < text.length) {
    const at = text.indexOf("@", searchFrom)
    if (at === -1) break
    const domainEnd = emailDomainEnd(text, at + 1)
    let leftStart = at
    while (leftStart > searchFrom && isEmailLocalCode(text.charCodeAt(leftStart - 1))) {
      leftStart--
    }
    if (domainEnd === -1 || leftStart === at) {
      searchFrom = at + 1
      continue
    }
    parts.push(text.slice(copiedUpTo, leftStart), "[email]")
    copiedUpTo = domainEnd
    searchFrom = domainEnd
  }
  parts.push(text.slice(copiedUpTo))
  return parts.join("")
}

export function maskText(text: string): string {
  return maskPhones(maskEmails(text))
}

export function maskValue(value: JsonValue): JsonValue {
  if (typeof value === "string") {
    return maskText(value)
  }
  if (Array.isArray(value)) {
    return value.map((entry) => maskValue(entry))
  }
  if (typeof value === "object" && value !== null) {
    const masked: Record<string, JsonValue> = {}
    for (const [key, entry] of Object.entries(value)) {
      masked[key] = maskValue(entry)
    }
    return masked
  }
  return value
}

export function maskState(state: TriageState): TriageState {
  return maskValue(state)
}

function maskNoulCriteria(
  criteria: NoulCriteria | undefined,
): NoulCriteria | undefined {
  if (criteria === undefined) return undefined
  return {
    ...(criteria.true === undefined
      ? {}
      : { true: maskText(criteria.true) }),
    ...(criteria.false === undefined
      ? {}
      : { false: maskText(criteria.false) }),
  }
}

function maskChoiceCriteria(
  criteria: Record<string, string | null>,
): Record<string, string | null> {
  const masked: Record<string, string | null> = {}
  for (const [name, description] of Object.entries(criteria)) {
    masked[name] = description === null ? null : maskText(description)
  }
  return masked
}

function maskNoulQuestion(
  question: Extract<Question, { type: "noul" }>,
  instructions: string | undefined,
): Question {
  const criteria = maskNoulCriteria(question.criteria)
  return {
    type: "noul",
    ...(instructions === undefined ? {} : { instructions }),
    ...(criteria === undefined ? {} : { criteria }),
  }
}

function maskChoiceQuestion(
  question: Extract<Question, { type: "choice" }>,
  instructions: string | undefined,
): Question {
  return {
    type: "choice",
    ...(instructions === undefined ? {} : { instructions }),
    criteria: maskChoiceCriteria(question.criteria),
  }
}

function maskScoreQuestion(
  question: Extract<Question, { type: "score" }>,
  instructions: string | undefined,
): Question {
  return {
    type: "score",
    ...(instructions === undefined ? {} : { instructions }),
    criteria: question.criteria.map((level) => maskText(level)),
  }
}

export function maskQuestion(question: Question): Question {
  const instructions =
    question.instructions === undefined ? undefined : maskText(question.instructions)
  if (question.type === "noul") {
    return maskNoulQuestion(question, instructions)
  }
  if (question.type === "choice") {
    return maskChoiceQuestion(question, instructions)
  }
  return maskScoreQuestion(question, instructions)
}

export function maskQuestions(questions: Record<string, Question>): Record<string, Question> {
  const masked: Record<string, Question> = {}
  for (const [id, question] of Object.entries(questions)) {
    masked[id] = maskQuestion(question)
  }
  return masked
}
