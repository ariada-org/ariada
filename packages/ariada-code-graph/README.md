# @ariada-org/code-graph

Parses TypeScript/JavaScript (including JSX/TSX) one file at a time
with the TypeScript compiler API and records declarations as graph
nodes — file, function, class, method, component, variable, type —
connected by `contains`, `imports`, `exports`, `calls` and `renders`
edges. That is the layer the scanner could not see: which component,
function or file a finding came from, and what else depends on it.

## Quick start

```ts
import {
  buildGraph,
  diffGraphs,
  openCodeGraphStore,
} from "@ariada-org/code-graph"

const graph = await buildGraph(["./src"])
const store = await openCodeGraphStore("./code-graph.db")
for (const file of [...new Set(graph.nodes.map((n) => n.filePath))]) {
  const nodes = graph.nodes.filter((n) => n.filePath === file)
  const edges = graph.edges.filter((e) => nodes.some((n) => n.id === e.from))
  store.putFile(file, nodes, edges)
}

const price = graph.nodes.find((n) => n.qualifiedName === "formatPrice")
const callers = price ? store.dependents(price.id, 2, ["calls"]) : []
const rebuilt = await buildGraph(["./src"])
const changes = diffGraphs(graph, rebuilt) // all empty for an unchanged tree
```

## Identity and change detection

Node ids derive from kind + qualified name (+ a within-file rank for
same-name duplicates), never from line position, so moving code
keeps its ids. When the same qualified name exists in several files,
ids get a deterministic `@<filePath>` suffix — unique names stay
path-independent; duplicates are path-scoped and documented as such.
Every node also carries a SHA-256 content hash of its own source
text: `diffGraphs` reports added/removed/changed ids, and an
unchanged rebuild reports zero changed nodes.

## Storage

SQLite via the built-in `node:sqlite` module (Node >= 24, or >= 22.5
with `--experimental-sqlite`). Where the runtime has no
`node:sqlite`, `openCodeGraphStore` falls back to an in-memory store
with identical semantics; `store.backend` says which one answered.
Queries: `getNode`, plus `dependents` / `dependencies` walks to a
given depth over selectable edge kinds.

## Incremental changes

`applyChange(store, { changedFiles, deletedFiles })` re-parses only
the changed files, rebuilds their outbound edges, deletes nodes of
removed files (and edges into them), bumps the graph version when
anything effectively changed, and returns the affected subgraph:
changed nodes plus their direct dependents on the pre-change graph.
Applying the same change twice is a no-op — empty diff, same
version. Measured on a synthetic 120-file tree: full build 420ms vs
21.6ms for a ten-file change (19.4x; see `examples/timing-report.json`,
absolute times vary with machine load, the ratio is the claim).

## Scope limits (v1)

- `obj.method()` calls are recorded but only resolved for `this.*`
  and bare/imported names.
- Re-export chains (`export { x } from "./y"`) record no edge.
- Anonymous functions get no node; their calls attribute to the
  enclosing named node.
- Component detection: PascalCase names, or a body that returns JSX.

## License

EUPL-1.2. See `LICENSE`.
