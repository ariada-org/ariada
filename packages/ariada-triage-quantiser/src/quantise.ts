// SPDX-License-Identifier: EUPL-1.2
import type { GraphNode, GraphSnapshot, ParsedFile } from "@ariada-org/code-graph"
import type { Question } from "@ariada-org/semantic-triage"

import { maskSecrets } from "./mask-secrets.js"

/**
 * A rule is one classifier question definition plus the deterministic
 * prefilter that decides which nodes it applies to. Only nodes whose
 * prefilter matched ever produce a quantum.
 */
export interface TriageRule {
  id: string
  question: Question
  prefilter: (node: GraphNode) => boolean
}

/** One classifier-ready unit: a node, a rule, and its masked text. */
export interface Quantum {
  nodeId: string
  ruleId: string
  text: string
  tokenEstimate: number
}

/** Rough token estimate (chars / 4). Packing budgets use this consistently. */
export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4))
}

export interface QuantiseNodeInput {
  node: GraphNode
  /** The node's own full source text. */
  sourceText: string
  /** Signatures (headers, not bodies) of what this node calls/renders. */
  calleeSignatures: readonly string[]
  /** Signatures of what calls/renders this node. */
  callerSignatures: readonly string[]
  /** Import specifiers of the node's file. */
  imports: readonly string[]
  /** Type names the node's source references. */
  typeNames: readonly string[]
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b))
}

/**
 * Assemble one quantum: node source plus callee/caller signatures,
 * imports and used type names — secret-shaped strings masked before
 * anything leaves the process. Deterministic for identical input.
 */
export function quantiseNode(input: QuantiseNodeInput, ruleId: string): Quantum {
  const lines: string[] = [
    `node ${input.node.kind}:${input.node.qualifiedName} (${input.node.filePath})`,
    "--- source ---",
    input.sourceText.trim(),
  ]
  const callees = sortedUnique(input.calleeSignatures)
  if (callees.length > 0) {
    lines.push("--- signatures of callees ---", ...callees.map((line) => `- ${line}`))
  }
  const callers = sortedUnique(input.callerSignatures)
  if (callers.length > 0) {
    lines.push("--- signatures of callers ---", ...callers.map((line) => `- ${line}`))
  }
  const imports = sortedUnique(input.imports)
  if (imports.length > 0) {
    lines.push("--- imports ---", ...imports.map((specifier) => `- ${specifier}`))
  }
  const typeNames = sortedUnique(input.typeNames)
  if (typeNames.length > 0) {
    lines.push("--- types used ---", ...typeNames.map((name) => `- ${name}`))
  }
  const text = maskSecrets(lines.join("\n"))
  return {
    nodeId: input.node.id,
    ruleId,
    text,
    tokenEstimate: estimateTokens(text),
  }
}

function usedTypeNames(sourceText: string, typeNames: ReadonlySet<string>): string[] {
  const found = new Set<string>()
  for (const match of sourceText.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const word = match[0]
    if (typeNames.has(word)) {
      found.add(word)
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b))
}

function adjacency(
  snapshot: GraphSnapshot,
  reverse: boolean,
): Map<string, string[]> {
  const byNode = new Map<string, string[]>()
  for (const edge of snapshot.edges) {
    if (edge.kind !== "calls" && edge.kind !== "renders") continue
    const from = reverse ? edge.to : edge.from
    const to = reverse ? edge.from : edge.to
    const list = byNode.get(from) ?? []
    list.push(to)
    byNode.set(from, list)
  }
  return byNode
}

/**
 * Collect quanta for every (node, rule) pair whose deterministic
 * prefilter matched. Parsed files supply sources and signatures;
 * the snapshot supplies resolved edges. File nodes are included in
 * iteration (a prefilter may legitimately target them); their
 * source is the whole file text.
 */
export function collectQuanta(
  parsedFiles: readonly ParsedFile[],
  snapshot: GraphSnapshot,
  rules: readonly TriageRule[],
): Quantum[] {
  const signatureById = new Map<string, string>()
  const sourceById = new Map<string, string>()
  const importsByFile = new Map<string, string[]>()
  for (const parsed of parsedFiles) {
    for (const [id, signature] of Object.entries(parsed.signatures)) {
      signatureById.set(id, signature)
    }
    for (const [id, source] of Object.entries(parsed.sources)) {
      sourceById.set(id, source)
    }
    importsByFile.set(
      parsed.filePath,
      parsed.imports.map((record) => record.specifier),
    )
  }
  const typeNameSet = new Set(
    snapshot.nodes.filter((node) => node.kind === "type").map((node) => node.name),
  )
  const calleesByNode = adjacency(snapshot, false)
  const callersByNode = adjacency(snapshot, true)
  const nodesById = new Map(snapshot.nodes.map((node) => [node.id, node]))
  const signatureOf = (nodeId: string): string => {
    const signature = signatureById.get(nodeId)
    if (signature !== undefined) return signature
    const node = nodesById.get(nodeId)
    return node === undefined ? nodeId : `${node.kind} ${node.qualifiedName}`
  }

  const quanta: Quantum[] = []
  for (const node of snapshot.nodes) {
    for (const rule of rules) {
      if (!rule.prefilter(node)) continue
      const sourceText = sourceById.get(node.id) ?? ""
      quanta.push(
        quantiseNode(
          {
            node,
            sourceText,
            calleeSignatures: (calleesByNode.get(node.id) ?? []).map(signatureOf),
            callerSignatures: (callersByNode.get(node.id) ?? []).map(signatureOf),
            imports: importsByFile.get(node.filePath) ?? [],
            typeNames: usedTypeNames(sourceText, typeNameSet),
          },
          rule.id,
        ),
      )
    }
  }
  return quanta
}
