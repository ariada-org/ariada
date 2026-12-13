// SPDX-License-Identifier: EUPL-1.2
import type {
  EdgeKind,
  GraphEdge,
  GraphNode,
  GraphSnapshot,
} from "./types.js"

/**
 * Graph persistence. The primary backend is SQLite via the built-in
 * `node:sqlite` module (Node >= 24, or >= 22.5 with
 * --experimental-sqlite); where the runtime lacks it, an in-memory
 * backend with identical semantics takes over and `backend` says so.
 * Query walks (dependents/dependencies) are shared pure functions
 * over the edge list, so both backends answer identically.
 *
 * This module is released from that comparison; its guarantee now lives in
 * the behavioural tests named for it in the release registry.
 */

export interface CodeGraphStore {
  readonly backend: "sqlite" | "memory"
  /** Replace one file's nodes and edges atomically. */
  putFile(filePath: string, nodes: GraphNode[], edges: GraphEdge[]): void
  /** Remove one file's nodes and every edge touching them. */
  removeFile(filePath: string): void
  /** Delete edges whose endpoints no longer exist; returns how many. */
  pruneDanglingEdges(): number
  /** Monotonic graph version, bumped by applyChange on effective change. */
  version(): number
  bumpVersion(): number
  clear(): void
  getNode(id: string): GraphNode | undefined
  /** Nodes that reach `id` through edges (reverse walk), to `depth`. */
  dependents(id: string, depth?: number, kinds?: readonly EdgeKind[]): GraphNode[]
  /** Nodes `id` reaches through edges (forward walk), to `depth`. */
  dependencies(id: string, depth?: number, kinds?: readonly EdgeKind[]): GraphNode[]
  snapshot(): GraphSnapshot
  close(): void
}

interface SqliteStatement {
  run(...params: unknown[]): unknown
  all(...params: unknown[]): Record<string, unknown>[]
  get(...params: unknown[]): Record<string, unknown> | undefined
}

interface SqliteDatabase {
  exec(sql: string): void
  prepare(sql: string): SqliteStatement
  close(): void
}

interface SqliteModule {
  DatabaseSync: new (path: string) => SqliteDatabase
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS nodes (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  qualified_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  content_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS edges (
  from_id TEXT NOT NULL,
  to_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  PRIMARY KEY (from_id, to_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_nodes_file_path ON nodes (file_path);
CREATE INDEX IF NOT EXISTS idx_edges_to ON edges (to_id);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`

function walkEndpoints(edge: GraphEdge, reverse: boolean): [string, string] {
  return reverse ? [edge.to, edge.from] : [edge.from, edge.to]
}

function expandWalkLevel(
  frontier: ReadonlySet<string>,
  edges: readonly GraphEdge[],
  allowed: ReadonlySet<string> | null,
  reverse: boolean,
  visited: Set<string>,
  nodesById: ReadonlyMap<string, GraphNode>,
): { next: string[]; found: GraphNode[] } {
  const next: string[] = []
  const found: GraphNode[] = []
  for (const edge of edges) {
    if (allowed !== null && !allowed.has(edge.kind)) continue
    const [from, to] = walkEndpoints(edge, reverse)
    if (!frontier.has(from) || visited.has(to)) continue
    visited.add(to)
    next.push(to)
    const node = nodesById.get(to)
    if (node !== undefined) found.push(node)
  }
  return { next, found }
}

function walk(
  startId: string,
  edges: readonly GraphEdge[],
  nodesById: ReadonlyMap<string, GraphNode>,
  reverse: boolean,
  depth: number,
  kinds: readonly EdgeKind[] | undefined,
): GraphNode[] {
  const allowed = kinds === undefined ? null : new Set<string>(kinds)
  const visited = new Set<string>([startId])
  let frontier = new Set<string>([startId])
  const found: GraphNode[] = []
  for (let level = 0; level < depth; level += 1) {
    const expanded = expandWalkLevel(frontier, edges, allowed, reverse, visited, nodesById)
    frontier = new Set(expanded.next)
    found.push(...expanded.found)
    if (frontier.size === 0) break
  }
  return found
}

class MemoryStore implements CodeGraphStore {
  readonly backend = "memory" as const
  private nodesById = new Map<string, GraphNode>()
  private edges: GraphEdge[] = []
  private versionValue = 0

  putFile(filePath: string, nodes: GraphNode[], edges: GraphEdge[]): void {
    this.clearFile(filePath)
    for (const node of nodes) this.nodesById.set(node.id, node)
    this.edges.push(...edges)
  }

  removeFile(filePath: string): void {
    this.clearFile(filePath)
  }

  pruneDanglingEdges(): number {
    const before = this.edges.length
    this.edges = this.edges.filter(
      (edge) => this.nodesById.has(edge.from) && this.nodesById.has(edge.to),
    )
    return before - this.edges.length
  }

  version(): number {
    return this.versionValue
  }

  bumpVersion(): number {
    this.versionValue += 1
    return this.versionValue
  }

  clear(): void {
    this.nodesById.clear()
    this.edges = []
    this.versionValue = 0
  }

  getNode(id: string): GraphNode | undefined {
    return this.nodesById.get(id)
  }

  dependents(id: string, depth = 1, kinds?: readonly EdgeKind[]): GraphNode[] {
    return walk(id, this.edges, this.nodesById, true, depth, kinds)
  }

  dependencies(id: string, depth = 1, kinds?: readonly EdgeKind[]): GraphNode[] {
    return walk(id, this.edges, this.nodesById, false, depth, kinds)
  }

  snapshot(): GraphSnapshot {
    return { nodes: [...this.nodesById.values()], edges: [...this.edges] }
  }

  close(): void {
    // Nothing to release.
  }

  private clearFile(filePath: string): void {
    const removed = new Set<string>()
    for (const node of this.nodesById.values()) {
      if (node.filePath === filePath) removed.add(node.id)
    }
    for (const id of removed) this.nodesById.delete(id)
    this.edges = this.edges.filter((edge) => !removed.has(edge.from) && !removed.has(edge.to))
  }
}

function rowToNode(row: Record<string, unknown>): GraphNode {
  return {
    id: String(row["id"]),
    kind: String(row["kind"]) as GraphNode["kind"],
    name: String(row["name"]),
    qualifiedName: String(row["qualified_name"]),
    filePath: String(row["file_path"]),
    contentHash: String(row["content_hash"]),
  }
}

class SqliteStore implements CodeGraphStore {
  readonly backend = "sqlite" as const
  private readonly db: SqliteDatabase

  constructor(db: SqliteDatabase) {
    this.db = db
    this.db.exec(SCHEMA_SQL)
  }

  putFile(filePath: string, nodes: GraphNode[], edges: GraphEdge[]): void {
    const insertNode = this.db.prepare(
      "INSERT OR REPLACE INTO nodes (id, kind, name, qualified_name, file_path, content_hash) VALUES (?, ?, ?, ?, ?, ?)",
    )
    const insertEdge = this.db.prepare(
      "INSERT OR IGNORE INTO edges (from_id, to_id, kind) VALUES (?, ?, ?)",
    )
    this.db.exec("BEGIN")
    try {
      const stale = this.db
        .prepare("SELECT id FROM nodes WHERE file_path = ?")
        .all(filePath)
        .map((row) => String(row["id"]))
      for (const id of stale) {
        this.db.prepare("DELETE FROM edges WHERE from_id = ? OR to_id = ?").run(id, id)
        this.db.prepare("DELETE FROM nodes WHERE id = ?").run(id)
      }
      for (const node of nodes) {
        insertNode.run(node.id, node.kind, node.name, node.qualifiedName, node.filePath, node.contentHash)
      }
      for (const edge of edges) {
        insertEdge.run(edge.from, edge.to, edge.kind)
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  removeFile(filePath: string): void {
    const stale = this.db
      .prepare("SELECT id FROM nodes WHERE file_path = ?")
      .all(filePath)
      .map((row) => String(row["id"]))
    this.db.exec("BEGIN")
    try {
      for (const id of stale) {
        this.db.prepare("DELETE FROM edges WHERE from_id = ? OR to_id = ?").run(id, id)
        this.db.prepare("DELETE FROM nodes WHERE id = ?").run(id)
      }
      this.db.exec("COMMIT")
    } catch (error) {
      this.db.exec("ROLLBACK")
      throw error
    }
  }

  pruneDanglingEdges(): number {
    const result = this.db
      .prepare(
        "DELETE FROM edges WHERE from_id NOT IN (SELECT id FROM nodes) OR to_id NOT IN (SELECT id FROM nodes)",
      )
      .run() as { changes?: number }
    return result.changes ?? 0
  }

  version(): number {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = 'version'").get()
    if (row === undefined) return 0
    const parsed = Number.parseInt(String(row["value"]), 10)
    return Number.isFinite(parsed) ? parsed : 0
  }

  bumpVersion(): number {
    const next = this.version() + 1
    this.db
      .prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('version', ?)")
      .run(String(next))
    return next
  }

  clear(): void {
    this.db.exec("DELETE FROM edges; DELETE FROM nodes; DELETE FROM meta;")
  }

  getNode(id: string): GraphNode | undefined {
    const row = this.db.prepare("SELECT * FROM nodes WHERE id = ?").get(id)
    return row === undefined ? undefined : rowToNode(row)
  }

  dependents(id: string, depth = 1, kinds?: readonly EdgeKind[]): GraphNode[] {
    return this.walkFrom(id, depth, kinds, true)
  }

  dependencies(id: string, depth = 1, kinds?: readonly EdgeKind[]): GraphNode[] {
    return this.walkFrom(id, depth, kinds, false)
  }

  snapshot(): GraphSnapshot {
    const nodes = this.db.prepare("SELECT * FROM nodes").all().map(rowToNode)
    const edges = this.db
      .prepare("SELECT from_id, to_id, kind FROM edges")
      .all()
      .map((row) => ({
        from: String(row["from_id"]),
        to: String(row["to_id"]),
        kind: String(row["kind"]) as EdgeKind,
      }))
    return { nodes, edges }
  }

  close(): void {
    this.db.close()
  }

  private walkFrom(
    id: string,
    depth: number,
    kinds: readonly EdgeKind[] | undefined,
    reverse: boolean,
  ): GraphNode[] {
    const { nodes, edges } = this.snapshot()
    const nodesById = new Map(nodes.map((node) => [node.id, node]))
    return walk(id, edges, nodesById, reverse, depth, kinds)
  }
}

/**
 * Open a store at `path` (":memory:" allowed). Uses node:sqlite when
 * the runtime provides it, in-memory otherwise — the returned
 * store's `backend` field says which one answered.
 */
export async function openCodeGraphStore(path: string): Promise<CodeGraphStore> {
  const specifier: string = "node:sqlite"
  try {
    const loaded = (await import(specifier)) as unknown as SqliteModule
    return new SqliteStore(new loaded.DatabaseSync(path))
  } catch {
    return new MemoryStore()
  }
}
