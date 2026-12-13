// SPDX-License-Identifier: EUPL-1.2
import { createHash } from "node:crypto"

import ts from "typescript"

import type {
  CallRecord,
  GraphEdge,
  GraphNode,
  ImportRecord,
  NodeKind,
  ParsedFile,
  RenderRecord,
} from "./types.js"

/**
 * One-file-at-a-time parse with the TypeScript compiler API.
 * Declarations become nodes; structural relations become edges
 * immediately (contains/exports), while imports/calls/renders are
 * recorded for the cross-file resolution pass in build.ts.
 * Node ids derive from kind + qualified name (+ within-file rank),
 * never from line position, so moving code keeps its ids.
 *
 * This module is released from that comparison; its guarantee now lives in
 * the behavioural tests named for it in the release registry.
 */

function contentHashOf(text: string): string {
  return createHash("sha256").update(text).digest("hex")
}

const SIGNATURE_CAP = 300

/**
 * Declaration header without body: for functions/methods the text
 * up to the body start, for classes up to the opening brace, for
 * types and variables the whole declaration (capped). Whitespace
 * collapsed so signatures compare stably across reformatting.
 */
function signatureOf(astNode: ts.Node, kind: NodeKind): string {
  const sourceText = astNode.getSourceFile().text
  const start = astNode.getStart()
  let end = astNode.end
  if (kind === "function" || kind === "method" || kind === "component") {
    const body = (astNode as ts.FunctionLikeDeclarationBase).body
    if (body !== undefined) {
      end = body.getStart()
    }
  } else if (kind === "class") {
    const braceIndex = sourceText.indexOf("{", start)
    if (braceIndex >= 0) {
      end = braceIndex
    }
  }
  const collapsed = sourceText.slice(start, end).replace(/\s+/g, " ").trim()
  return collapsed.length > SIGNATURE_CAP ? `${collapsed.slice(0, SIGNATURE_CAP)}…` : collapsed
}

function scriptKindFor(filePath: string): ts.ScriptKind {
  if (filePath.endsWith(".tsx")) return ts.ScriptKind.TSX
  if (filePath.endsWith(".jsx")) return ts.ScriptKind.JSX
  if (/\.(js|mjs|cjs)$/.test(filePath)) return ts.ScriptKind.JS
  return ts.ScriptKind.TS
}

function identifierText(name: ts.DeclarationName | undefined): string | undefined {
  if (name === undefined) return undefined
  if (ts.isIdentifier(name)) return name.text
  if (ts.isStringLiteral(name)) return name.text
  return undefined
}

function hasModifier(node: object, kind: ts.SyntaxKind): boolean {
  const modifiers = (node as { modifiers?: readonly ts.Modifier[] | undefined }).modifiers
  return (modifiers ?? []).some((modifier) => modifier.kind === kind)
}

function returnsJsx(node: ts.FunctionLikeDeclarationBase): boolean {
  const body = node.body
  if (body === undefined) return false
  if (ts.isJsxElement(body) || ts.isJsxSelfClosingElement(body)) return true
  if (!ts.isBlock(body)) return false
  return body.statements.some(
    (statement) =>
      ts.isReturnStatement(statement) &&
      statement.expression !== undefined &&
      (ts.isJsxElement(statement.expression) || ts.isJsxSelfClosingElement(statement.expression)),
  )
}

function isComponentName(name: string): boolean {
  return /^[A-Z]/.test(name)
}

class FileWalker {
  readonly nodes: GraphNode[] = []
  readonly edges: GraphEdge[] = []
  readonly imports: ImportRecord[] = []
  readonly calls: CallRecord[] = []
  readonly renders: RenderRecord[] = []
  readonly exportedNames: Record<string, string> = {}
  readonly signatures: Record<string, string> = {}
  readonly sources: Record<string, string> = {}
  private readonly rankByBaseId = new Map<string, number>()
  private readonly declBySimpleName = new Map<string, string>()
  private readonly fileId: string

  constructor(
    private readonly filePath: string,
    fileNode: GraphNode,
  ) {
    this.fileId = fileNode.id
    this.nodes.push(fileNode)
  }

  private createNode(
    kind: NodeKind,
    name: string,
    qualifiedName: string,
    astNode: ts.Node,
    parentId: string,
  ): string {
    const baseId = `${kind}:${qualifiedName}`
    const rank = this.rankByBaseId.get(baseId) ?? 0
    this.rankByBaseId.set(baseId, rank + 1)
    const id = rank === 0 ? baseId : `${baseId}#${rank + 1}`
    const sourceText = astNode.getText()
    this.nodes.push({
      id,
      kind,
      name,
      qualifiedName,
      filePath: this.filePath,
      contentHash: contentHashOf(sourceText),
    })
    this.signatures[id] = signatureOf(astNode, kind)
    this.sources[id] = sourceText
    if (!this.declBySimpleName.has(name)) {
      this.declBySimpleName.set(name, id)
    }
    this.edges.push({ from: parentId, to: id, kind: "contains" })
    return id
  }

  private registerExport(
    nodeId: string,
    exportName: string,
    exported: boolean,
    isDefault: boolean,
  ): void {
    if (!exported) return
    this.exportedNames[exportName] = nodeId
    this.edges.push({ from: this.fileId, to: nodeId, kind: "exports" })
    if (isDefault) {
      this.exportedNames["default"] = nodeId
    }
  }

  visit(node: ts.Node, parentId: string, prefix: string, enclosingId: string): void {
    if (this.visitDeclarationKind(node, parentId, prefix)) return
    if (this.visitVariableKind(node, parentId, prefix, enclosingId)) return
    if (ts.isCallExpression(node)) {
      this.recordCall(node, enclosingId)
    }
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
      this.recordRender(node, enclosingId)
    }
    if (this.visitImportExportKind(node, parentId, prefix, enclosingId)) return
    node.forEachChild((child) => this.visit(child, parentId, prefix, enclosingId))
  }

  private visitDeclarationKind(node: ts.Node, parentId: string, prefix: string): boolean {
    if (ts.isFunctionDeclaration(node)) {
      this.visitFunctionLike(node, parentId, prefix)
      return true
    }
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      this.visitClass(node, parentId, prefix)
      return true
    }
    if (ts.isMethodDeclaration(node)) {
      this.visitMethod(node, parentId, prefix)
      return true
    }
    return false
  }

  private visitVariableKind(
    node: ts.Node,
    parentId: string,
    prefix: string,
    enclosingId: string,
  ): boolean {
    if (ts.isVariableStatement(node)) {
      const exported = hasModifier(node, ts.SyntaxKind.ExportKeyword)
      for (const declaration of node.declarationList.declarations) {
        this.visitVariable(declaration, parentId, prefix, enclosingId, exported)
      }
      return true
    }
    if (ts.isVariableDeclaration(node)) {
      this.visitVariable(node, parentId, prefix, enclosingId, false)
      return true
    }
    if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isEnumDeclaration(node)) {
      this.visitTypeDecl(node, parentId, prefix)
      return true
    }
    if (ts.isPropertyAssignment(node) && isFunctionLike(node.initializer)) {
      this.visitFunctionLike(node.initializer, parentId, prefix, identifierText(node.name))
      return true
    }
    return false
  }

  private visitImportExportKind(
    node: ts.Node,
    parentId: string,
    prefix: string,
    enclosingId: string,
  ): boolean {
    if (ts.isImportDeclaration(node)) {
      this.recordImport(node)
      return true
    }
    if (ts.isExportDeclaration(node)) {
      this.recordExportList(node)
      return true
    }
    if (ts.isExportAssignment(node)) {
      this.recordExportAssignment(node)
      return true
    }
    return this.visitModuleKind(node, parentId, prefix, enclosingId)
  }

  private visitModuleKind(
    node: ts.Node,
    parentId: string,
    prefix: string,
    enclosingId: string,
  ): boolean {
    if (!ts.isModuleDeclaration(node)) return false
    const moduleName = identifierText(node.name) ?? ""
    const nestedPrefix = moduleName === "" ? prefix : `${prefix}${moduleName}.`
    if (node.body !== undefined) {
      this.visit(node.body, parentId, nestedPrefix, enclosingId)
    }
    return true
  }

  private visitFunctionLike(
    node: ts.FunctionLikeDeclarationBase,
    parentId: string,
    prefix: string,
    nameOverride?: string,
    exportedFlag = false,
  ): void {
    const name = nameOverride ?? identifierText(node.name)
    if (name === undefined) {
      node.forEachChild((child) => this.visit(child, parentId, prefix, parentId))
      return
    }
    const component = isComponentName(name) || returnsJsx(node)
    const kind: NodeKind = component ? "component" : "function"
    const qualifiedName = `${prefix}${name}`
    const nodeId = this.createNode(kind, name, qualifiedName, node, parentId)
    this.registerExport(
      nodeId,
      name,
      exportedFlag || hasModifier(node, ts.SyntaxKind.ExportKeyword),
      hasModifier(node, ts.SyntaxKind.DefaultKeyword),
    )
    node.forEachChild((child) => {
      if (child !== node.name) {
        this.visit(child, nodeId, `${qualifiedName}.`, nodeId)
      }
    })
  }

  private visitClass(
    node: ts.ClassDeclaration | ts.ClassExpression,
    parentId: string,
    prefix: string,
    exportedFlag = false,
  ): void {
    const name = identifierText(node.name)
    if (name === undefined) {
      node.forEachChild((child) => this.visit(child, parentId, prefix, parentId))
      return
    }
    const qualifiedName = `${prefix}${name}`
    const nodeId = this.createNode("class", name, qualifiedName, node, parentId)
    this.registerExport(
      nodeId,
      name,
      exportedFlag || hasModifier(node, ts.SyntaxKind.ExportKeyword),
      hasModifier(node, ts.SyntaxKind.DefaultKeyword),
    )
    node.forEachChild((child) => {
      if (child !== node.name) {
        this.visit(child, nodeId, `${qualifiedName}.`, nodeId)
      }
    })
  }

  private visitMethod(node: ts.MethodDeclaration, parentId: string, prefix: string): void {
    const name = identifierText(node.name) ?? "constructor"
    const qualifiedName = `${prefix}${name}`
    const nodeId = this.createNode("method", name, qualifiedName, node, parentId)
    node.forEachChild((child) => {
      if (child !== node.name) {
        this.visit(child, nodeId, `${qualifiedName}.`, nodeId)
      }
    })
  }

  private visitVariable(
    node: ts.VariableDeclaration,
    parentId: string,
    prefix: string,
    enclosingId: string,
    exported = false,
  ): void {
    const name = identifierText(node.name)
    const initializer = node.initializer
    if (name === undefined || initializer === undefined) {
      if (initializer !== undefined) {
        this.visit(initializer, parentId, prefix, enclosingId)
      }
      return
    }
    if (isFunctionLike(initializer)) {
      this.visitFunctionLike(initializer, parentId, prefix, name, exported)
      return
    }
    if (ts.isClassExpression(initializer)) {
      this.visitClass(initializer, parentId, prefix, exported)
      return
    }
    const qualifiedName = `${prefix}${name}`
    const nodeId = this.createNode("variable", name, qualifiedName, node, parentId)
    this.registerExport(nodeId, name, exported, false)
    this.visit(initializer, nodeId, `${qualifiedName}.`, nodeId)
  }

  private visitTypeDecl(
    node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.EnumDeclaration,
    parentId: string,
    prefix: string,
  ): void {
    const name = identifierText(node.name)
    if (name === undefined) return
    const qualifiedName = `${prefix}${name}`
    const nodeId = this.createNode("type", name, qualifiedName, node, parentId)
    this.registerExport(
      nodeId,
      name,
      hasModifier(node, ts.SyntaxKind.ExportKeyword),
      hasModifier(node, ts.SyntaxKind.DefaultKeyword),
    )
  }

  private recordCall(node: ts.CallExpression, enclosingId: string): void {
    const calleeName = calleeNameOf(node.expression)
    if (calleeName !== undefined) {
      this.calls.push({ fromNodeId: enclosingId, calleeName })
    }
  }

  private recordRender(
    node: ts.JsxSelfClosingElement | ts.JsxOpeningElement,
    enclosingId: string,
  ): void {
    if (!ts.isIdentifier(node.tagName)) return
    if (!isComponentName(node.tagName.text)) return
    this.renders.push({ fromNodeId: enclosingId, componentName: node.tagName.text })
  }

  private recordImport(node: ts.ImportDeclaration): void {
    if (!ts.isStringLiteral(node.moduleSpecifier)) return
    const bindings: ImportRecord["bindings"] = []
    const clause = node.importClause
    if (clause !== undefined) {
      if (clause.name !== undefined) {
        bindings.push({ localName: clause.name.text, importedName: "default" })
      }
      const named = clause.namedBindings
      if (named !== undefined && ts.isNamespaceImport(named)) {
        bindings.push({ localName: named.name.text, importedName: "*" })
      } else if (named !== undefined && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          bindings.push({
            localName: element.name.text,
            importedName: element.propertyName?.text ?? element.name.text,
          })
        }
      }
    }
    this.imports.push({ specifier: node.moduleSpecifier.text, bindings })
  }

  private recordExportList(node: ts.ExportDeclaration): void {
    if (node.moduleSpecifier !== undefined) return
    if (node.exportClause === undefined || !ts.isNamedExports(node.exportClause)) return
    for (const element of node.exportClause.elements) {
      const localName = element.propertyName?.text ?? element.name.text
      const nodeId = this.declBySimpleName.get(localName)
      if (nodeId === undefined) continue
      this.exportedNames[element.name.text] = nodeId
      this.edges.push({ from: this.fileId, to: nodeId, kind: "exports" })
    }
  }

  private recordExportAssignment(node: ts.ExportAssignment): void {
    if (!ts.isIdentifier(node.expression)) return
    const nodeId = this.declBySimpleName.get(node.expression.text)
    if (nodeId === undefined) return
    this.exportedNames["default"] = nodeId
    this.edges.push({ from: this.fileId, to: nodeId, kind: "exports" })
  }
}

function isFunctionLike(node: ts.Node): node is ts.ArrowFunction | ts.FunctionExpression {
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node)
}

function calleeNameOf(expression: ts.Expression): string | undefined {
  if (ts.isIdentifier(expression)) return expression.text
  if (ts.isPropertyAccessExpression(expression)) {
    if (expression.expression.kind === ts.SyntaxKind.ThisKeyword) {
      return `this.${expression.name.text}`
    }
    return expression.name.text
  }
  return undefined
}

/** Parse one source file into graph nodes and local edges/records. */
export function parseFile(filePath: string, sourceText: string): ParsedFile {
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(filePath),
  )
  const baseName = filePath.split("/").pop() ?? filePath
  const fileNode: GraphNode = {
    id: `file:${filePath}`,
    kind: "file",
    name: baseName,
    qualifiedName: filePath,
    filePath,
    contentHash: contentHashOf(sourceText),
  }
  const walker = new FileWalker(filePath, fileNode)
  walker.sources[fileNode.id] = sourceText
  sourceFile.forEachChild((child) => walker.visit(child, fileNode.id, "", fileNode.id))
  return {
    filePath,
    nodes: walker.nodes,
    edges: walker.edges,
    imports: walker.imports,
    calls: walker.calls,
    renders: walker.renders,
    exportedNames: walker.exportedNames,
    signatures: walker.signatures,
    sources: walker.sources,
  }
}
