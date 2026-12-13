// SPDX-License-Identifier: EUPL-1.2

/**
 * Code-graph shapes. Node ids are stable under code motion: they
 * derive from kind + qualified name + duplicate rank, never from
 * file position. A separate content hash changes whenever the
 * node's own source text changes, which is what change detection
 * compares.
 */

export type NodeKind =
  | "file"
  | "function"
  | "class"
  | "method"
  | "component"
  | "variable"
  | "type"

export type EdgeKind = "contains" | "imports" | "exports" | "calls" | "renders"

export interface GraphNode {
  id: string
  kind: NodeKind
  /** Simple (unqualified) declaration name; file base name for files. */
  name: string
  /** Dot-joined enclosing names; the simple name at top level. */
  qualifiedName: string
  /** Repo-relative posix path of the containing file. */
  filePath: string
  /** SHA-256 hex of the node's own source text. */
  contentHash: string
}

export interface GraphEdge {
  from: string
  to: string
  kind: EdgeKind
}

export interface ImportBinding {
  localName: string
  importedName: string
}

export interface ImportRecord {
  specifier: string
  bindings: ImportBinding[]
}

export interface CallRecord {
  fromNodeId: string
  calleeName: string
}

export interface RenderRecord {
  fromNodeId: string
  componentName: string
}

/** One parsed file, before cross-file resolution. */
export interface ParsedFile {
  filePath: string
  nodes: GraphNode[]
  edges: GraphEdge[]
  imports: ImportRecord[]
  calls: CallRecord[]
  renders: RenderRecord[]
  /** Local names this file exports, mapped to their graph node ids. */
  exportedNames: Record<string, string>
  /**
   * Declaration header text per node id (signature without body),
   * whitespace-collapsed and capped. For classifier quanta: the
   * signature is what a callee/caller contributes, never its body.
   */
  signatures: Record<string, string>
  /** Full source text per node id, for classifier quanta. */
  sources: Record<string, string>
}

export interface GraphSnapshot {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface GraphDiff {
  added: string[]
  removed: string[]
  /** Ids present in both whose content hash changed. */
  changed: string[]
}
