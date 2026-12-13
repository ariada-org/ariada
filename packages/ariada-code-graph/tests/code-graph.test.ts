// SPDX-License-Identifier: EUPL-1.2
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import {
  applyChange,
  buildGraph,
  diffGraphs,
  openCodeGraphStore,
  parseFile,
  type GraphSnapshot,
} from "../src/index.js"

const LIB_SOURCE = `
export interface Money { amount: number; currency: string }
export type CurrencyCode = 'EUR' | 'SEK';
export enum UnitType { Mass, Volume }
export const TAX_RATE = 0.2;
export function formatPrice(cents: number): string {
  return (cents / 100).toFixed(2);
}
export class PriceTag {
  constructor(private readonly cents: number) {}
  render(): string {
    return formatPrice(this.cents);
  }
}
const helper = (value: number): number => value * 2;
export function withTax(cents: number): number {
  return helper(cents) * (1 + TAX_RATE);
}
`

const PRICE_TAG_SOURCE = `
export function PriceTag(props: { cents: number }): string {
  return String(props.cents);
}
`

const VIEW_SOURCE = `
import { formatPrice, type Money } from '../lib';
import { PriceTag } from './PriceTag';

export function PriceTagView(money: Money) {
  return <div><PriceTag cents={money.amount} />{formatPrice(money.amount)}</div>;
}
export const Badge = () => <span>Sale</span>;
`

const APP_SOURCE = `
import { withTax, type Money } from './lib';
import { PriceTagView } from './components/PriceTagView';

export function total(cents: number): number {
  return withTax(cents);
}
export function screen(money: Money) {
  return PriceTagView(money);
}
`

async function writeTree(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ariada-code-graph-"))
  for (const [relativePath, content] of Object.entries(files)) {
    const full = join(root, relativePath)
    await mkdir(dirname(full), { recursive: true })
    await writeFile(full, content)
  }
  return root
}

function standardTree(): Record<string, string> {
  return {
    "lib.ts": LIB_SOURCE,
    "components/PriceTag.tsx": PRICE_TAG_SOURCE,
    "components/PriceTagView.tsx": VIEW_SOURCE,
    "app.ts": APP_SOURCE,
  }
}

describe("parseFile", () => {
  it("records every node kind and local edge kind in one file", () => {
    const parsed = parseFile("lib.ts", LIB_SOURCE)
    const kinds = new Set(parsed.nodes.map((node) => node.kind))
    expect(kinds.has("file")).toBe(true)
    expect(kinds.has("function")).toBe(true)
    expect(kinds.has("class")).toBe(true)
    expect(kinds.has("method")).toBe(true)
    expect(kinds.has("variable")).toBe(true)
    expect(kinds.has("type")).toBe(true)
    const edgeKinds = new Set(parsed.edges.map((edge) => edge.kind))
    expect(edgeKinds.has("contains")).toBe(true)
    expect(edgeKinds.has("exports")).toBe(true)
    expect(parsed.exportedNames["formatPrice"]).toBeDefined()
    expect(parsed.exportedNames["default"]).toBeUndefined()
  })

  it("classifies PascalCase and JSX-returning functions as components", () => {
    const parsed = parseFile(
      "view.tsx",
      `export function Widget() { return <span>x</span> }\nexport const Badge = () => <b>y</b>;\nfunction plain() { return 1 }\n`,
    )
    const byName = new Map(parsed.nodes.map((node) => [node.name, node.kind]))
    expect(byName.get("Widget")).toBe("component")
    expect(byName.get("Badge")).toBe("component")
    expect(byName.get("plain")).toBe("function")
  })
})

describe("buildGraph over a fixture tree", () => {
  let root: string
  beforeEach(async () => {
    root = await writeTree(standardTree())
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it("resolves imports, calls and renders across files", async () => {
    const graph: GraphSnapshot = await buildGraph([root])
    const hasEdge = (fromName: string, toName: string, kind: string) =>
      graph.edges.some((edge) => {
        const from = graph.nodes.find((node) => node.id === edge.from)
        const to = graph.nodes.find((node) => node.id === edge.to)
        return from?.name === fromName && to?.name === toName && edge.kind === kind
      })
    expect(hasEdge("PriceTagView", "PriceTag", "renders")).toBe(true)
    expect(hasEdge("PriceTagView", "formatPrice", "calls")).toBe(true)
    expect(hasEdge("render", "formatPrice", "calls")).toBe(true)
    expect(hasEdge("total", "withTax", "calls")).toBe(true)
    expect(hasEdge("withTax", "helper", "calls")).toBe(true)
    expect(
      graph.edges.some(
        (edge) => edge.kind === "imports" && edge.to.endsWith("lib.ts"),
      ),
    ).toBe(true)
  })

  it("rebuilding an unchanged tree reports zero changed nodes", async () => {
    const first = await buildGraph([root])
    const second = await buildGraph([root])
    expect(diffGraphs(first, second)).toEqual({ added: [], removed: [], changed: [] })
  })

  it("symbol ids survive a file move; content hash follows body edits", async () => {
    const first = await buildGraph([root])
    const formatPriceBefore = first.nodes.find((node) => node.name === "formatPrice")
    expect(formatPriceBefore).toBeDefined()

    const movedRoot = await writeTree({
      "money/lib.ts": LIB_SOURCE.replace("(cents / 100).toFixed(2)", "(cents / 100).toFixed(3)"),
      "components/PriceTag.tsx": PRICE_TAG_SOURCE,
      "components/PriceTagView.tsx": VIEW_SOURCE.replace(
        "from '../lib'",
        "from '../money/lib'",
      ),
      "app.ts": APP_SOURCE.replace("from './lib'", "from './money/lib'"),
    })
    try {
      const moved = await buildGraph([movedRoot])
      const formatPriceAfter = moved.nodes.find((node) => node.name === "formatPrice")
      expect(formatPriceAfter?.id).toBe(formatPriceBefore?.id)
      expect(formatPriceAfter?.contentHash).not.toBe(formatPriceBefore?.contentHash)
      const diff = diffGraphs(first, moved)
      expect(diff.changed).toContain(formatPriceBefore?.id)
    } finally {
      await rm(movedRoot, { recursive: true, force: true })
    }
  })

  it("store answers node, dependents and dependencies queries", async () => {
    const graph = await buildGraph([root])
    const store = await openCodeGraphStore(":memory:")
    try {
      const byFile = new Map<string, typeof graph.nodes>()
      for (const node of graph.nodes) {
        const list = byFile.get(node.filePath) ?? []
        list.push(node)
        byFile.set(node.filePath, list)
      }
      const fileIds = new Set(
        graph.nodes.filter((n) => n.kind === "file").map((n) => n.filePath),
      )
      for (const filePath of fileIds) {
        const fileNodes = byFile.get(filePath) ?? []
        const fileEdges = graph.edges.filter((edge) =>
          fileNodes.some((node) => node.id === edge.from),
        )
        store.putFile(filePath, fileNodes, fileEdges)
      }

      const formatPrice = graph.nodes.find((node) => node.name === "formatPrice")
      expect(formatPrice).toBeDefined()
      if (formatPrice === undefined) return
      expect(store.getNode(formatPrice.id)?.kind).toBe("function")
      const depsOfRender = store
        .dependencies("method:PriceTag.render")
        .map((node) => node.name)
      expect(depsOfRender).toContain("formatPrice")
      const dependentsOfFormat = store
        .dependents(formatPrice.id, 1, ["calls"])
        .map((node) => node.name)
      expect(dependentsOfFormat).toContain("render")
      expect(dependentsOfFormat).toContain("PriceTagView")
      const deep = store.dependencies("function:total", 2).map((node) => node.name)
      expect(deep).toContain("withTax")
      expect(deep).toContain("helper")
      expect(store.snapshot().nodes.length).toBe(graph.nodes.length)
    } finally {
      store.close()
    }
  })
})

describe("applyChange", () => {
  let root: string
  beforeEach(async () => {
    root = await writeTree(standardTree())
  })
  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  async function populatedStore() {
    const graph = await buildGraph([root])
    const store = await openCodeGraphStore(":memory:")
    const byFile = new Map<string, typeof graph.nodes>()
    for (const node of graph.nodes) {
      const list = byFile.get(node.filePath) ?? []
      list.push(node)
      byFile.set(node.filePath, list)
    }
    for (const [filePath, nodes] of byFile) {
      const edges = graph.edges.filter((edge) => nodes.some((node) => node.id === edge.from))
      store.putFile(filePath, nodes, edges)
    }
    return { graph, store }
  }

  it("reports changed nodes + direct dependents and bumps the version", async () => {
    const { graph, store } = await populatedStore()
    try {
      const changedSource = LIB_SOURCE.replace("(cents / 100).toFixed(2)", "(cents / 100).toFixed(3)")
      const result = applyChange(store, {
        changedFiles: [{ filePath: "lib.ts", sourceText: changedSource }],
      })
      const formatPrice = graph.nodes.find((node) => node.name === "formatPrice")
      expect(formatPrice).toBeDefined()
      if (formatPrice === undefined) return
      expect(result.diff.changed).toContain(formatPrice.id)
      expect(result.diff.added).toEqual([])
      expect(result.diff.removed).toEqual([])
      const affectedIds = result.affected.map((node) => node.id)
      expect(affectedIds).toContain(formatPrice.id)
      expect(affectedIds).toContain("method:PriceTag.render")
      expect(affectedIds).toContain("component:PriceTagView")
      expect(result.version).toBe(1)
      expect(store.version()).toBe(1)
    } finally {
      store.close()
    }
  })

  it("is idempotent: same change again is an empty diff at the same version", async () => {
    const { store } = await populatedStore()
    try {
      const changedSource = LIB_SOURCE.replace("(cents / 100).toFixed(2)", "(cents / 100).toFixed(3)")
      const change = { changedFiles: [{ filePath: "lib.ts", sourceText: changedSource }] }
      const first = applyChange(store, change)
      const second = applyChange(store, change)
      expect(second.diff).toEqual({ added: [], removed: [], changed: [] })
      expect(second.affected).toEqual([])
      expect(second.version).toBe(first.version)
    } finally {
      store.close()
    }
  })

  it("deleting a file removes its nodes and every edge touching them", async () => {
    const { graph, store } = await populatedStore()
    try {
      const view = graph.nodes.find((node) => node.name === "PriceTagView")
      expect(view).toBeDefined()
      if (view === undefined) return
      const result = applyChange(store, { changedFiles: [], deletedFiles: ["components/PriceTagView.tsx"] })
      expect(result.diff.removed).toContain(view.id)
      expect(store.getNode(view.id)).toBeUndefined()
      const after = store.snapshot()
      expect(after.edges.some((edge) => edge.from === view.id || edge.to === view.id)).toBe(false)
      expect(after.nodes.some((node) => node.filePath === "components/PriceTagView.tsx")).toBe(false)
      // No dangling endpoints anywhere after the pass.
      const ids = new Set(after.nodes.map((node) => node.id))
      expect(after.edges.every((edge) => ids.has(edge.from) && ids.has(edge.to))).toBe(true)
    } finally {
      store.close()
    }
  })

  it("rebuilds outbound edges of changed files", async () => {
    const { store } = await populatedStore()
    try {
      const changedApp = APP_SOURCE.replace(
        "import { withTax, type Money } from './lib';",
        "import { formatPrice, type Money } from './lib';",
      ).replace("return withTax(cents);", "return Number(formatPrice(cents));")
      applyChange(store, { changedFiles: [{ filePath: "app.ts", sourceText: changedApp }] })
      const deps = store.dependencies("function:total", 1, ["calls"]).map((node) => node.name)
      expect(deps).toContain("formatPrice")
      expect(deps).not.toContain("withTax")
    } finally {
      store.close()
    }
  })
})
