// SPDX-License-Identifier: EUPL-1.2
//
// Timing report generator (issue #1007): builds a synthetic
// 120-file TypeScript tree, times a full buildGraph against an
// applyChange of ten edited files, and writes timing-report.json
// next to this script. Build the package first:
//
//   pnpm --filter @ariada-org/code-graph build
//   node examples/benchmark.mjs
//
// Absolute times depend on the machine and its current load (the
// load average at measurement time is recorded in the report);
// the full-vs-incremental ratio is the claim, not the absolutes.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { loadavg , tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { performance } from "node:perf_hooks"
import { fileURLToPath } from "node:url"

import { applyChange, buildGraph, openCodeGraphStore } from "../dist/index.js"

const here = dirname(fileURLToPath(import.meta.url))
const FILE_COUNT = 120
const CHANGED_COUNT = 10

function moduleSource(index, variant) {
  const offset = variant === "changed" ? 1000 : 0
  const importLine =
    index === 0 ? "" : `import { fn${index - 1} } from "./mod-${index - 1}.js";\n`
  const callLine =
    index === 0 ? "return value + 0;" : `return fn${index - 1}(value) + ${index + offset};`
  return `${importLine}export function fn${index}(value: number): number {\n  ${callLine}\n}\n\nexport class Service${index} {\n  run(value: number): number {\n    return fn${index}(value);\n  }\n}\n`
}

const root = await mkdtemp(join(tmpdir(), "ariada-code-graph-bench-"))
try {
  for (let index = 0; index < FILE_COUNT; index += 1) {
    await mkdir(join(root, "src"), { recursive: true })
    await writeFile(join(root, "src", `mod-${index}.ts`), moduleSource(index, "base"))
  }

  const fullStart = performance.now()
  const graph = await buildGraph([join(root, "src")])
  const fullBuildMs = performance.now() - fullStart

  const store = await openCodeGraphStore(":memory:")
  const nodesByFile = new Map()
  for (const node of graph.nodes) {
    const list = nodesByFile.get(node.filePath) ?? []
    list.push(node)
    nodesByFile.set(node.filePath, list)
  }
  for (const [filePath, nodes] of nodesByFile) {
    const edges = graph.edges.filter((edge) => nodes.some((node) => node.id === edge.from))
    store.putFile(filePath, nodes, edges)
  }

  const changedFiles = []
  for (let index = FILE_COUNT - CHANGED_COUNT; index < FILE_COUNT; index += 1) {
    changedFiles.push({
      filePath: `src/mod-${index}.ts`,
      sourceText: moduleSource(index, "changed"),
    })
  }
  const changeStart = performance.now()
  const result = applyChange(store, { changedFiles })
  const applyChangeMs = performance.now() - changeStart
  store.close()

  const report = {
    generatedAt: new Date().toISOString(),
    machineLoadAverage: loadavg().map((value) => Math.round(value * 10) / 10),
    files: FILE_COUNT,
    changedFiles: CHANGED_COUNT,
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    backend: store.backend,
    fullBuildMs: Math.round(fullBuildMs * 10) / 10,
    applyChangeMs: Math.round(applyChangeMs * 10) / 10,
    speedup: Math.round((fullBuildMs / applyChangeMs) * 10) / 10,
    affectedNodes: result.affected.length,
    version: result.version,
    note: "Absolute times vary with machine load; the full-vs-incremental ratio is the claim.",
  }
  const outPath = join(here, "timing-report.json")
  await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`)
  console.log(JSON.stringify(report, null, 2))
} finally {
  await rm(root, { recursive: true, force: true })
}
