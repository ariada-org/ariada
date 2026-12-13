// SPDX-License-Identifier: EUPL-1.2
import { createHash } from "node:crypto"
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative, resolve, sep } from "node:path"

import { parseFile } from "./parse.js"
import type { CodeGraphStore } from "./store.js"
import type {
  GraphDiff,
  GraphEdge,
  GraphNode,
  GraphSnapshot,
  ImportRecord,
  ParsedFile,
} from "./types.js"

/**
 * Build a whole-tree graph: parse every TS/JS file under the roots,
 * rewrite cross-file id collisions deterministically, then resolve
 * imports/calls/renders into cross-file edges. Node ids stay stable
 * under code motion for unique qualified names; duplicates across
 * files get a path-scoped suffix (documented in the README).
 *
 * This module is released from that comparison; its guarantee now lives in
 * the behavioural tests named for it in the release registry.
 */

const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mts",
  ".cts",
  ".mjs",
  ".cjs",
])
const SKIPPED_DIRS = new Set(["node_modules", "dist", ".git", "coverage"])

function toPosix(path: string): string {
  return path.split(sep).join("/")
}

async function collectFiles(root: string, into: string[]): Promise<void> {
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(root, entry.name)
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) {
        await collectFiles(full, into)
      }
    } else if (entry.isFile()) {
      const dot = entry.name.lastIndexOf(".")
      const extension = dot >= 0 ? entry.name.slice(dot) : ""
      if (SOURCE_EXTENSIONS.has(extension)) {
        into.push(full)
      }
    }
  }
}

function commonBaseDir(roots: readonly string[]): string {
  const split = roots.map((root) => resolve(root).split(sep).filter((part) => part !== ""))
  let common = split[0] ?? []
  for (const parts of split.slice(1)) {
    let index = 0
    while (
      index < common.length &&
      index < parts.length &&
      common[index] === parts[index]
    ) {
      index += 1
    }
    common = common.slice(0, index)
  }
  return `${sep}${common.join(sep)}`
}

function indexNodeIdsByFile(
  parsedFiles: readonly ParsedFile[],
): Map<string, Set<string>> {
  const filesById = new Map<string, Set<string>>()
  for (const parsed of parsedFiles) {
    for (const node of parsed.nodes) {
      const files = filesById.get(node.id) ?? new Set<string>()
      files.add(parsed.filePath)
      filesById.set(node.id, files)
    }
  }
  return filesById
}

function remapCollidingNodeIds(
  parsed: ParsedFile,
  filesById: ReadonlyMap<string, Set<string>>,
): Map<string, string> {
  const remap = new Map<string, string>()
  for (const node of parsed.nodes) {
    const files = filesById.get(node.id)
    if (files !== undefined && files.size > 1) {
      const rewritten = `${node.id}@${parsed.filePath}`
      remap.set(node.id, rewritten)
      node.id = rewritten
    }
  }
  return remap
}

function applyIdRemap(parsed: ParsedFile, remap: ReadonlyMap<string, string>): void {
  for (const edge of parsed.edges) {
    edge.from = remap.get(edge.from) ?? edge.from
    edge.to = remap.get(edge.to) ?? edge.to
  }
  for (const [name, id] of Object.entries(parsed.exportedNames)) {
    parsed.exportedNames[name] = remap.get(id) ?? id
  }
}

function rewriteCollisions(parsedFiles: ParsedFile[]): void {
  const filesById = indexNodeIdsByFile(parsedFiles)
  for (const parsed of parsedFiles) {
    const remap = remapCollidingNodeIds(parsed, filesById)
    if (remap.size === 0) continue
    applyIdRemap(parsed, remap)
  }
}

const RESOLUTION_EXTENSIONS = ["", ...SOURCE_EXTENSIONS]

function resolveRelativeImport(
  fromFilePath: string,
  specifier: string,
  filePaths: ReadonlySet<string>,
): string | undefined {
  if (!specifier.startsWith(".")) return undefined
  const joined = toPosix(join(dirname(fromFilePath), specifier))
  for (const extension of RESOLUTION_EXTENSIONS) {
    const candidate = `${joined}${extension}`
    if (filePaths.has(candidate)) return candidate
    const indexCandidate = `${joined}/index${extension}`
    if (filePaths.has(indexCandidate)) return indexCandidate
  }
  return undefined
}

function externalFileNode(specifier: string): GraphNode {
  return {
    id: `file:external:${specifier}`,
    kind: "file",
    name: specifier,
    qualifiedName: specifier,
    filePath: specifier,
    contentHash: createHash("sha256").update(specifier).digest("hex"),
  }
}

function externalNodeFor(map: Map<string, GraphNode>, specifier: string): GraphNode {
  let node = map.get(specifier)
  if (node === undefined) {
    node = externalFileNode(specifier)
    map.set(specifier, node)
  }
  return node
}

function findDeclByName(nodes: readonly GraphNode[], name: string, kind?: string): GraphNode | undefined {
  const matches = nodes.filter(
    (node) => node.name === name && node.kind !== "file" && (kind === undefined || node.kind === kind),
  )
  if (matches.length === 0) return undefined
  matches.sort((a, b) => {
    const depthDelta = a.qualifiedName.split(".").length - b.qualifiedName.split(".").length
    return depthDelta !== 0 ? depthDelta : a.id.localeCompare(b.id)
  })
  return matches[0]
}

interface ResolutionMaps {
  fileByPath: Map<string, ParsedFile>
  fileNodeIdByPath: Map<string, string>
  bindingTargets: Map<string, Map<string, string>>
}

function edgeKeyOf(edge: GraphEdge): string {
  return `${edge.from}|${edge.to}|${edge.kind}`
}

class EdgeCollector {
  readonly edges: GraphEdge[] = []
  private readonly seen = new Set<string>()

  constructor(initial: readonly GraphEdge[] = []) {
    this.edges.push(...initial)
    for (const edge of initial) {
      this.seen.add(edgeKeyOf(edge))
    }
  }

  push(edge: GraphEdge): void {
    const key = edgeKeyOf(edge)
    if (!this.seen.has(key)) {
      this.seen.add(key)
      this.edges.push(edge)
    }
  }
}

function pushCallEdges(
  parsed: ParsedFile,
  maps: ResolutionMaps,
  collector: EdgeCollector,
): void {
  for (const call of parsed.calls) {
    const targetId = resolveCallee(parsed, maps, call.fromNodeId, call.calleeName)
    if (targetId !== undefined && targetId !== call.fromNodeId) {
      collector.push({ from: call.fromNodeId, to: targetId, kind: "calls" })
    }
  }
}

function pushRenderEdges(
  parsed: ParsedFile,
  maps: ResolutionMaps,
  collector: EdgeCollector,
): void {
  for (const render of parsed.renders) {
    const targetId = resolveCallee(
      parsed,
      maps,
      render.fromNodeId,
      render.componentName,
      "component",
    )
    if (targetId !== undefined && targetId !== render.fromNodeId) {
      collector.push({ from: render.fromNodeId, to: targetId, kind: "renders" })
    }
  }
}

function indexParsedFiles(parsedFiles: readonly ParsedFile[]): {
  fileByPath: Map<string, ParsedFile>
  fileNodeIdByPath: Map<string, string>
} {
  const fileByPath = new Map<string, ParsedFile>()
  const fileNodeIdByPath = new Map<string, string>()
  for (const parsed of parsedFiles) {
    fileByPath.set(parsed.filePath, parsed)
    const fileNode = parsed.nodes.find((node) => node.kind === "file")
    if (fileNode !== undefined) {
      fileNodeIdByPath.set(parsed.filePath, fileNode.id)
    }
  }
  return { fileByPath, fileNodeIdByPath }
}

function addImportRecordBindings(
  bindings: Map<string, string>,
  parsed: ParsedFile,
  record: ImportRecord,
  fileByPath: ReadonlyMap<string, ParsedFile>,
  filePaths: ReadonlySet<string>,
): void {
  const targetPath = resolveRelativeImport(parsed.filePath, record.specifier, filePaths)
  if (targetPath === undefined) return
  const targetFile = fileByPath.get(targetPath)
  if (targetFile === undefined) return
  for (const binding of record.bindings) {
    const exportedId = targetFile.exportedNames[binding.importedName]
    const nodeId =
      exportedId ??
      findDeclByName(targetFile.nodes, binding.importedName)?.id
    if (nodeId !== undefined) {
      bindings.set(binding.localName, nodeId)
    }
  }
}

function buildBindingTargets(
  parsedFiles: readonly ParsedFile[],
  fileByPath: ReadonlyMap<string, ParsedFile>,
): Map<string, Map<string, string>> {
  const filePaths = new Set(fileByPath.keys())
  const bindingTargets = new Map<string, Map<string, string>>()
  for (const parsed of parsedFiles) {
    const bindings = new Map<string, string>()
    for (const record of parsed.imports) {
      addImportRecordBindings(bindings, parsed, record, fileByPath, filePaths)
    }
    bindingTargets.set(parsed.filePath, bindings)
  }
  return bindingTargets
}

function buildResolutionMaps(parsedFiles: readonly ParsedFile[]): ResolutionMaps {
  const { fileByPath, fileNodeIdByPath } = indexParsedFiles(parsedFiles)
  const bindingTargets = buildBindingTargets(parsedFiles, fileByPath)
  return { fileByPath, fileNodeIdByPath, bindingTargets }
}

function resolveCallee(
  parsed: ParsedFile,
  maps: ResolutionMaps,
  fromNodeId: string,
  calleeName: string,
  preferredKind?: string,
): string | undefined {
  const nodesById = new Map(parsed.nodes.map((node) => [node.id, node]))
  if (calleeName.startsWith("this.")) {
    const methodName = calleeName.slice("this.".length)
    const fromNode = nodesById.get(fromNodeId)
    if (fromNode === undefined) return undefined
    const ownerQualified = fromNode.qualifiedName.split(".").slice(0, -1).join(".")
    const qualified = ownerQualified === "" ? methodName : `${ownerQualified}.${methodName}`
    return parsed.nodes.find((node) => node.qualifiedName === qualified)?.id
  }
  const imported = maps.bindingTargets.get(parsed.filePath)?.get(calleeName)
  if (imported !== undefined) return imported
  const local =
    findDeclByName(parsed.nodes, calleeName, preferredKind) ??
    findDeclByName(parsed.nodes, calleeName)
  return local?.id
}

async function collectUniqueFiles(absoluteRoots: readonly string[]): Promise<string[]> {
  const collected: string[] = []
  for (const root of absoluteRoots) {
    await collectFiles(root, collected)
  }
  return [...new Set(collected.map((file) => resolve(file)))].sort((a, b) =>
    a.localeCompare(b),
  )
}

async function parseCollectedFiles(
  uniqueFiles: readonly string[],
  base: string,
): Promise<ParsedFile[]> {
  const parsedFiles: ParsedFile[] = []
  for (const absolute of uniqueFiles) {
    const filePath = toPosix(relative(base, absolute))
    const text = await readFile(absolute, "utf8")
    parsedFiles.push(parseFile(filePath, text))
  }
  return parsedFiles
}

function pushImportEdges(
  parsed: ParsedFile,
  maps: ResolutionMaps,
  filePaths: ReadonlySet<string>,
  fileNodeId: string,
  collector: EdgeCollector,
  externalNodes: Map<string, GraphNode>,
): void {
  for (const record of parsed.imports) {
    const targetPath = resolveRelativeImport(parsed.filePath, record.specifier, filePaths)
    const targetId =
      targetPath === undefined
        ? externalNodeFor(externalNodes, record.specifier).id
        : (maps.fileNodeIdByPath.get(targetPath) ??
          externalNodeFor(externalNodes, record.specifier).id)
    collector.push({ from: fileNodeId, to: targetId, kind: "imports" })
  }
}

function addResolvedFileEdges(
  parsed: ParsedFile,
  maps: ResolutionMaps,
  filePaths: ReadonlySet<string>,
  collector: EdgeCollector,
  externalNodes: Map<string, GraphNode>,
): void {
  const fileNodeId = maps.fileNodeIdByPath.get(parsed.filePath)
  if (fileNodeId === undefined) return
  pushImportEdges(parsed, maps, filePaths, fileNodeId, collector, externalNodes)
  pushCallEdges(parsed, maps, collector)
  pushRenderEdges(parsed, maps, collector)
}

function sortGraphEdges(edges: GraphEdge[]): void {
  edges.sort((a, b) => {
    const byFrom = a.from.localeCompare(b.from)
    if (byFrom !== 0) return byFrom
    const byTo = a.to.localeCompare(b.to)
    return byTo !== 0 ? byTo : a.kind.localeCompare(b.kind)
  })
}

/** Parse every source file under the roots and resolve cross-file edges. */
export async function buildGraphDetailed(
  roots: readonly string[],
): Promise<{ snapshot: GraphSnapshot; parsedFiles: ParsedFile[] }> {
  const absoluteRoots = roots.map((root) => resolve(root))
  const base = commonBaseDir(absoluteRoots)
  const uniqueFiles = await collectUniqueFiles(absoluteRoots)
  const parsedFiles = await parseCollectedFiles(uniqueFiles, base)
  rewriteCollisions(parsedFiles)
  const maps = buildResolutionMaps(parsedFiles)

  const nodes: GraphNode[] = []
  const collector = new EdgeCollector()
  const externalNodes = new Map<string, GraphNode>()
  const filePaths = new Set(maps.fileByPath.keys())

  for (const parsed of parsedFiles) {
    nodes.push(...parsed.nodes)
    for (const edge of parsed.edges) {
      collector.push(edge)
    }
    addResolvedFileEdges(parsed, maps, filePaths, collector, externalNodes)
  }
  nodes.push(...externalNodes.values())

  nodes.sort((a, b) => a.id.localeCompare(b.id))
  sortGraphEdges(collector.edges)
  return { snapshot: { nodes, edges: collector.edges }, parsedFiles }
}

/** Parse every source file under the roots and resolve cross-file edges. */
export async function buildGraph(roots: readonly string[]): Promise<GraphSnapshot> {
  const detailed = await buildGraphDetailed(roots)
  return detailed.snapshot
}

function addTargetNodeBindings(
  bindings: Map<string, string>,
  targetNodes: readonly GraphNode[],
  record: ImportRecord,
): void {
  for (const binding of record.bindings) {
    const decl = findDeclByName(targetNodes, binding.importedName)
    if (decl !== undefined) {
      bindings.set(binding.localName, decl.id)
    }
  }
}

function addParsedImportBindings(
  bindings: Map<string, string>,
  parsed: ParsedFile,
  record: ImportRecord,
  indexNodesByFile: ReadonlyMap<string, GraphNode[]>,
  filePaths: ReadonlySet<string>,
  externalFor: (specifier: string) => GraphNode,
  collector: EdgeCollector,
  fileNode: GraphNode | undefined,
): void {
  const targetPath = resolveRelativeImport(parsed.filePath, record.specifier, filePaths)
  const targetNodes = targetPath === undefined ? [] : (indexNodesByFile.get(targetPath) ?? [])
  const targetFileNode = targetNodes.find((node) => node.kind === "file")
  const targetId = targetFileNode?.id ?? externalFor(record.specifier).id
  if (fileNode !== undefined) {
    collector.push({ from: fileNode.id, to: targetId, kind: "imports" })
  }
  addTargetNodeBindings(bindings, targetNodes, record)
}

function resolveParsedEdges(
  parsed: ParsedFile,
  indexNodesByFile: ReadonlyMap<string, GraphNode[]>,
  filePaths: ReadonlySet<string>,
  externalFor: (specifier: string) => GraphNode,
): GraphEdge[] {
  const collector = new EdgeCollector(parsed.edges)
  const fileNode = parsed.nodes.find((node) => node.kind === "file")
  const bindings = new Map<string, string>()
  for (const record of parsed.imports) {
    addParsedImportBindings(
      bindings,
      parsed,
      record,
      indexNodesByFile,
      filePaths,
      externalFor,
      collector,
      fileNode,
    )
  }
  const maps: ResolutionMaps = {
    fileByPath: new Map(),
    fileNodeIdByPath: new Map(),
    bindingTargets: new Map([[parsed.filePath, bindings]]),
  }
  pushCallEdges(parsed, maps, collector)
  pushRenderEdges(parsed, maps, collector)
  return collector.edges
}

export interface ChangeSet {
  changedFiles: Array<{ filePath: string; sourceText: string }>
  deletedFiles?: readonly string[]
}

export interface ApplyChangeResult {
  affected: GraphNode[]
  version: number
  diff: GraphDiff
}

/**
 * Incrementally apply a changeset to a populated store: re-parse
 * only the changed files, rebuild their outbound edges, remove
 * edges into deleted nodes, bump the graph version when anything
 * effectively changed, and return the affected subgraph (changed
 * nodes plus their direct dependents on the pre-change graph).
 * Applying the same change twice is a no-op (empty diff, same
 * version). Known v1 limit: cross-file duplicate qualified names
 * are not re-suffixed here; buildGraph remains the canonical
 * full-rebuild path.
 */
export function applyChange(
  store: CodeGraphStore,
  change: ChangeSet,
): ApplyChangeResult {
  const before = store.snapshot()
  const beforeById = new Map(before.nodes.map((node) => [node.id, node]))
  const deletedPaths = new Set(change.deletedFiles ?? [])
  const parsedList = change.changedFiles.map((file) => parseFile(file.filePath, file.sourceText))
  const changedPaths = new Set(parsedList.map((parsed) => parsed.filePath))

  const afterById = new Map(beforeById)
  for (const old of before.nodes) {
    if (changedPaths.has(old.filePath) || deletedPaths.has(old.filePath)) {
      afterById.delete(old.id)
    }
  }
  for (const parsed of parsedList) {
    for (const node of parsed.nodes) {
      afterById.set(node.id, node)
    }
  }
  const diff = diffGraphs(
    { nodes: [...beforeById.values()], edges: [] },
    { nodes: [...afterById.values()], edges: [] },
  )
  const changedIds = new Set([...diff.added, ...diff.removed, ...diff.changed])
  const affectedIds = new Set(changedIds)
  for (const edge of before.edges) {
    if (changedIds.has(edge.to)) {
      affectedIds.add(edge.from)
    }
  }

  const indexNodes = [
    ...before.nodes.filter(
      (node) => !changedPaths.has(node.filePath) && !deletedPaths.has(node.filePath),
    ),
    ...parsedList.flatMap((parsed) => parsed.nodes),
  ]
  const indexNodesByFile = new Map<string, GraphNode[]>()
  for (const node of indexNodes) {
    const list = indexNodesByFile.get(node.filePath) ?? []
    list.push(node)
    indexNodesByFile.set(node.filePath, list)
  }
  const filePaths = new Set(
    indexNodes.filter((node) => node.kind === "file").map((node) => node.filePath),
  )
  const externalNodes = new Map<string, GraphNode>()
  const externalFor = (specifier: string): GraphNode =>
    externalNodeFor(externalNodes, specifier)

  for (const path of deletedPaths) {
    store.removeFile(path)
  }
  for (const parsed of parsedList) {
    const resolved = resolveParsedEdges(parsed, indexNodesByFile, filePaths, externalFor)
    store.putFile(parsed.filePath, [...parsed.nodes, ...externalNodes.values()], resolved)
  }
  const pruned = store.pruneDanglingEdges()

  const after = store.snapshot()
  const beforeKeys = new Set(before.edges.map(edgeKeyOf))
  const afterKeys = new Set(after.edges.map(edgeKeyOf))
  const edgesChanged =
    pruned > 0 ||
    beforeKeys.size !== afterKeys.size ||
    [...afterKeys].some((key) => !beforeKeys.has(key))
  const nodesChanged = diff.added.length + diff.removed.length + diff.changed.length > 0
  if (nodesChanged || edgesChanged) {
    store.bumpVersion()
  }

  const afterByIdNow = new Map(after.nodes.map((node) => [node.id, node]))
  const affected = [...affectedIds]
    .map((id) => afterByIdNow.get(id) ?? beforeById.get(id))
    .filter((node): node is GraphNode => node !== undefined)
  affected.sort((a, b) => a.id.localeCompare(b.id))
  return { affected, version: store.version(), diff }
}

/** Compare two snapshots by node id and content hash. */
export function diffGraphs(before: GraphSnapshot, after: GraphSnapshot): GraphDiff {
  const beforeById = new Map(before.nodes.map((node) => [node.id, node]))
  const afterById = new Map(after.nodes.map((node) => [node.id, node]))
  const added: string[] = []
  const removed: string[] = []
  const changed: string[] = []
  for (const [id, node] of afterById) {
    const previous = beforeById.get(id)
    if (previous === undefined) {
      added.push(id)
    } else if (previous.contentHash !== node.contentHash) {
      changed.push(id)
    }
  }
  for (const id of beforeById.keys()) {
    if (!afterById.has(id)) removed.push(id)
  }
  const byString = (a: string, b: string): number => a.localeCompare(b)
  added.sort(byString)
  removed.sort(byString)
  changed.sort(byString)
  return { added, removed, changed }
}
