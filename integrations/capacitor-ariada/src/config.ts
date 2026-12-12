// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { access, open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep, win32 } from 'node:path';

import { CapacitorAriadaError } from './errors.js';

export interface ParsedCapacitorConfig {
  readonly configPath: string;
  readonly webDir?: string;
  readonly serverUrl?: string;
}

export interface ResolveCapacitorTargetOptions {
  readonly projectRoot?: string;
  readonly configPath?: string;
  readonly webDir?: string;
  readonly url?: string;
  readonly target?: 'auto' | 'webDir' | 'serverUrl';
}

export type ResolvedCapacitorTarget = {
  readonly kind: 'webDir';
  readonly projectRoot: string;
  readonly webDir: string;
  readonly configPath?: string;
} | {
  readonly kind: 'url';
  readonly projectRoot: string;
  readonly url: string;
  readonly configPath?: string;
};

interface ConfigToken {
  readonly kind: 'string' | 'identifier' | 'number' | 'punctuation';
  readonly value: string;
  readonly offset: number;
}

const CONFIG_NAMES = ['capacitor.config.ts', 'capacitor.config.json'];
const MAX_CONFIG_BYTES = 1024 * 1024;
const UNKNOWN = Symbol('unknown-static-value');

type StaticValue = string | number | boolean | null | typeof UNKNOWN | { [key: string]: StaticValue };

function isPathInside(root: string, candidate: string): boolean {
  const pathFromRoot = relative(root, candidate);
  return (pathFromRoot === '' ||
    (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== '..' && !isAbsolute(pathFromRoot)));
}

function assertRelativePath(value: string, label: string): void {
  if (value.length === 0 ||
    value.includes('\0') ||
    isAbsolute(value) ||
    win32.isAbsolute(value)) {
    throw new CapacitorAriadaError('PATH_OUTSIDE_PROJECT', `${label} must be a non-empty path relative to the Capacitor project root`, { value });
  }
}

async function resolveProjectRoot(input?: string): Promise<string> {
  const requested = resolve(input ?? process.cwd());
  try {
    const root = await realpath(requested);
    const metadata = await stat(root);
    if (!metadata.isDirectory())
      throw new Error('not a directory');
    return root;
  }
  catch (error) {
    throw new CapacitorAriadaError('TARGET_INVALID', `Capacitor project root is not an accessible directory: ${requested}`, { cause: error instanceof Error ? error.message : String(error) });
  }
}

async function resolveExistingPathInside(projectRoot: string, value: string, label: string): Promise<string> {
  assertRelativePath(value, label);
  const lexicalPath = resolve(projectRoot, value);
  if (!isPathInside(projectRoot, lexicalPath)) {
    throw new CapacitorAriadaError('PATH_OUTSIDE_PROJECT', `${label} escapes the project root`, {
      value,
    });
  }
  try {
    const canonicalPath = await realpath(lexicalPath);
    if (!isPathInside(projectRoot, canonicalPath)) {
      throw new CapacitorAriadaError('PATH_OUTSIDE_PROJECT', `${label} resolves through a symlink outside the project root`, { value });
    }
    return canonicalPath;
  }
  catch (error) {
    if (error instanceof CapacitorAriadaError)
      throw error;
    throw new CapacitorAriadaError('TARGET_INVALID', `${label} does not exist: ${lexicalPath}`, {
      cause: error instanceof Error ? error.message : String(error),
    });
  }
}

function normalizeHttpUrl(value: string, label: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  }
  catch {
    throw new CapacitorAriadaError('TARGET_INVALID', `${label} is not a valid URL`, { value });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CapacitorAriadaError('TARGET_INVALID', `${label} must use http or https`, { value });
  }
  if (parsed.username || parsed.password) {
    throw new CapacitorAriadaError('TARGET_INVALID', `${label} must not contain credentials`, {
      value,
    });
  }
  return parsed.href;
}

async function discoverConfigPath(projectRoot: string, explicitPath?: string): Promise<string> {
  if (explicitPath) {
    const resolved = await resolveExistingPathInside(projectRoot, explicitPath, 'configPath');
    if (!resolved.endsWith('.json') && !resolved.endsWith('.ts')) {
      throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'configPath must point to capacitor.config.json or capacitor.config.ts', { configPath: resolved });
    }
    return resolved;
  }
  const found: string[] = [];
  for (const name of CONFIG_NAMES) {
    const candidate = resolve(projectRoot, name);
    try {
      await access(candidate);
      found.push(candidate);
    }
    catch {
      // Missing candidates are expected during discovery.
    }
  }
  if (found.length === 0) {
    throw new CapacitorAriadaError('CONFIG_NOT_FOUND', `No ${CONFIG_NAMES.join(' or ')} found in ${projectRoot}`);
  }
  if (found.length > 1) {
    throw new CapacitorAriadaError('CONFIG_AMBIGUOUS', 'Both capacitor.config.ts and capacitor.config.json exist; pass configPath explicitly', { candidates: found });
  }
  return found[0] as string;
}

function decodeEscape(source: string, index: number): { value: string; next: number } {
  const escaped = source[index];
  const simple: Record<string, string> = {
    b: '\b',
    f: '\f',
    n: '\n',
    r: '\r',
    t: '\t',
    v: '\v',
    '0': '\0',
    '\\': '\\',
    "'": "'",
    '"': '"',
    '`': '`',
  };
  if (escaped !== undefined && escaped in simple) {
    return { value: simple[escaped] as string, next: index + 1 };
  }
  if (escaped === 'x') {
    const hex = source.slice(index + 1, index + 3);
    if (!/^[0-9a-f]{2}$/i.test(hex))
      throw new Error('invalid hexadecimal escape');
    return { value: String.fromCodePoint(Number.parseInt(hex, 16)), next: index + 3 };
  }
  if (escaped === 'u') {
    const hex = source.slice(index + 1, index + 5);
    if (!/^[0-9a-f]{4}$/i.test(hex))
      throw new Error('invalid Unicode escape');
    return { value: String.fromCodePoint(Number.parseInt(hex, 16)), next: index + 5 };
  }
  if (escaped === '\n')
    return { value: '', next: index + 1 };
  if (escaped === '\r' && source[index + 1] === '\n')
    return { value: '', next: index + 2 };
  if (escaped === undefined)
    throw new Error('unterminated escape');
  return { value: escaped, next: index + 1 };
}

function lineCommentEnd(source: string, index: number): number {
  const end = source.indexOf('\n', index + 2);
  return end === -1 ? source.length : end;
}

function blockCommentEnd(source: string, index: number): number {
  const end = source.indexOf('*/', index + 2);
  if (end === -1) {
    throw new CapacitorAriadaError('CONFIG_INVALID', 'Unterminated comment in TypeScript config');
  }
  return end + 2;
}

function skipTrivia(source: string, start: number): number {
  let index = start;
  while (index < source.length) {
    const char = source[index] as string;
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (source.startsWith('//', index)) {
      index = lineCommentEnd(source, index);
      continue;
    }
    if (source.startsWith('/*', index)) {
      index = blockCommentEnd(source, index);
      continue;
    }
    break;
  }
  return index;
}

function readEscape(source: string, index: number): { value: string; next: number } {
  try {
    return decodeEscape(source, index + 1);
  }
  catch (error) {
    throw new CapacitorAriadaError('CONFIG_INVALID', 'Invalid string escape in config', {
      offset: index,
      cause: error instanceof Error ? error.message : String(error),
    });
  }
}

function readStringToken(source: string, start: number): { token: ConfigToken; next: number } {
  const quote = source[start] as string;
  let value = '';
  let index = start + 1;
  let closed = false;
  while (index < source.length) {
    const current = source[index] as string;
    if (current === quote) {
      index += 1;
      closed = true;
      break;
    }
    if (quote === '`' && current === '$' && source[index + 1] === '{') {
      throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'Template interpolation is not supported in capacitor.config.ts; pass an explicit option');
    }
    if (current === '\\') {
      const decoded = readEscape(source, index);
      value += decoded.value;
      index = decoded.next;
      continue;
    }
    value += current;
    index += 1;
  }
  if (!closed) {
    throw new CapacitorAriadaError('CONFIG_INVALID', 'Unterminated string in TypeScript config', {
      offset: start,
    });
  }
  return { token: { kind: 'string', value, offset: start }, next: index };
}

function readRunToken(
  source: string,
  start: number,
  continuation: RegExp,
  kind: 'identifier' | 'number',
): { token: ConfigToken; next: number } {
  let index = start + 1;
  while (index < source.length && continuation.test(source[index] as string))
    index += 1;
  return { token: { kind, value: source.slice(start, index), offset: start }, next: index };
}

function tokenizeTypeScript(source: string): ConfigToken[] {
  const tokens: ConfigToken[] = [];
  let index = 0;
  while (index < source.length) {
    index = skipTrivia(source, index);
    if (index >= source.length)
      break;
    const char = source[index] as string;
    if (char === '"' || char === "'" || char === '`') {
      const read = readStringToken(source, index);
      tokens.push(read.token);
      index = read.next;
    }
    else if (/[A-Za-z_$]/.test(char)) {
      const read = readRunToken(source, index, /[A-Za-z0-9_$]/, 'identifier');
      tokens.push(read.token);
      index = read.next;
    }
    else if (/[0-9]/.test(char)) {
      const read = readRunToken(source, index, /[0-9._]/, 'number');
      tokens.push(read.token);
      index = read.next;
    }
    else {
      tokens.push({ kind: 'punctuation', value: char, offset: index });
      index += 1;
    }
  }
  return tokens;
}

function skipExpression(tokens: readonly ConfigToken[], start: number): number {
  const stack: string[] = [];
  const closing: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  let index = start;
  while (index < tokens.length) {
    const value = tokens[index]?.value;
    if (value !== undefined && value in closing) {
      stack.push(closing[value] as string);
    }
    else if (stack.length > 0 && value === stack[stack.length - 1]) {
      stack.pop();
    }
    else if (stack.length === 0 && (value === ',' || value === '}')) {
      break;
    }
    index += 1;
  }
  return index;
}

function parseStaticValue(tokens: readonly ConfigToken[], start: number): { value: StaticValue; next: number } {
  const token = tokens[start];
  if (!token)
    return { value: UNKNOWN, next: start };
  if (token.kind === 'string')
    return { value: token.value, next: start + 1 };
  if (token.kind === 'number') {
    const value = Number(token.value.replaceAll('_', ''));
    return Number.isFinite(value)
      ? { value, next: start + 1 }
      : { value: UNKNOWN, next: skipExpression(tokens, start) };
  }
  if (token.value === 'true')
    return { value: true, next: start + 1 };
  if (token.value === 'false')
    return { value: false, next: start + 1 };
  if (token.value === 'null')
    return { value: null, next: start + 1 };
  if (token.value === '{')
    return parseStaticObject(tokens, start);
  return { value: UNKNOWN, next: skipExpression(tokens, start) };
}

function parseObjectEntry(
  tokens: readonly ConfigToken[],
  index: number,
  value: Record<string, StaticValue>,
): number {
  const token = tokens[index] as ConfigToken;
  if (token.value === '.' && tokens[index + 1]?.value === '.' && tokens[index + 2]?.value === '.') {
    return skipExpression(tokens, index + 3);
  }
  if (token.kind !== 'identifier' && token.kind !== 'string') {
    let next = skipExpression(tokens, index);
    if (tokens[next]?.value === ',')
      next += 1;
    return next;
  }
  const key = token.value;
  let cursor = index + 1;
  if (tokens[cursor]?.value === '?')
    cursor += 1;
  if (tokens[cursor]?.value !== ':') {
    value[key] = UNKNOWN;
    return skipExpression(tokens, cursor);
  }
  const parsed = parseStaticValue(tokens, cursor + 1);
  value[key] = parsed.value;
  cursor = parsed.next;
  if (tokens[cursor]?.value !== ',' && tokens[cursor]?.value !== '}') {
    cursor = skipExpression(tokens, cursor);
  }
  return cursor;
}

function parseStaticObject(tokens: readonly ConfigToken[], start: number): { value: Record<string, StaticValue>; next: number } {
  if (tokens[start]?.value !== '{') {
    throw new CapacitorAriadaError('CONFIG_INVALID', 'Expected a static object literal');
  }
  const value: Record<string, StaticValue> = {};
  let index = start + 1;
  while (index < tokens.length) {
    const token = tokens[index];
    if (!token)
      break;
    if (token.value === '}')
      return { value, next: index + 1 };
    if (token.value === ',') {
      index += 1;
      continue;
    }
    index = parseObjectEntry(tokens, index, value);
  }
  throw new CapacitorAriadaError('CONFIG_INVALID', 'Unterminated object in TypeScript config');
}

function findDefaultExport(tokens: readonly ConfigToken[]): number {
  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index]?.value === 'export' && tokens[index + 1]?.value === 'default') {
      return index;
    }
  }
  throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'capacitor.config.ts must have a static default export');
}

function declaresName(tokens: readonly ConfigToken[], index: number, name: string): boolean {
  const keyword = tokens[index]?.value;
  return (keyword === 'const' || keyword === 'let' || keyword === 'var') &&
    tokens[index + 1]?.value === name;
}

function findInitializerEquals(tokens: readonly ConfigToken[], from: number, limit: number): number {
  for (let cursor = from; cursor < limit; cursor += 1) {
    if (tokens[cursor]?.value === '=')
      return cursor + 1;
    if (tokens[cursor]?.value === ';')
      return -1;
  }
  return -1;
}

function findObjectInitializer(tokens: readonly ConfigToken[], name: string, exportIndex: number): number {
  let initializer = -1;
  for (let index = 0; index < exportIndex; index += 1) {
    if (!declaresName(tokens, index, name))
      continue;
    const equals = findInitializerEquals(tokens, index + 2, exportIndex);
    if (equals !== -1)
      initializer = equals;
  }
  return initializer;
}

function parseTypeScriptObject(source: string): Record<string, StaticValue> {
  const tokens = tokenizeTypeScript(source);
  const exportIndex = findDefaultExport(tokens);
  const exported = tokens[exportIndex + 2];
  if (exported?.value === '{')
    return parseStaticObject(tokens, exportIndex + 2).value;
  if (exported?.kind !== 'identifier') {
    throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'The TypeScript default export must be an object literal or a const object');
  }
  const initializer = findObjectInitializer(tokens, exported.value, exportIndex);
  if (initializer === -1 || tokens[initializer]?.value !== '{') {
    throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'The exported Capacitor config must be initialized with a static object literal');
  }
  return parseStaticObject(tokens, initializer).value;
}

function extractConfigValues(value: Record<string, StaticValue>, configPath: string): ParsedCapacitorConfig {
  const webDir = value['webDir'];
  if (webDir !== undefined && typeof webDir !== 'string') {
    throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'webDir must be a static string literal; pass webDir explicitly for dynamic configs', { configPath });
  }
  const server = value['server'];
  let serverUrl: string | undefined;
  if (server !== undefined && server !== null) {
    if (server === UNKNOWN || typeof server !== 'object') {
      throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'server must be a static object literal; pass url explicitly for dynamic configs', { configPath });
    }
    const rawUrl = server['url'];
    if (rawUrl !== undefined && typeof rawUrl !== 'string') {
      throw new CapacitorAriadaError('CONFIG_UNSUPPORTED', 'server.url must be a static string literal; pass url explicitly for dynamic configs', { configPath });
    }
    serverUrl = rawUrl;
  }
  return {
    configPath,
    ...(webDir === undefined ? {} : { webDir }),
    ...(serverUrl === undefined ? {} : { serverUrl }),
  };
}

export async function loadCapacitorConfig(projectRootInput?: string, configPathInput?: string): Promise<ParsedCapacitorConfig> {
  const projectRoot = await resolveProjectRoot(projectRootInput);
  const configPath = await discoverConfigPath(projectRoot, configPathInput);
  // One open, and both questions asked of the handle. Asking the path twice —
  // once for its kind and size, once for its bytes — leaves a gap in which the
  // name can come to mean a different file, and the size bound then vouches
  // for contents it never saw. (Recorded divergence from dist/, whose
  // recovered form asked twice; see the release registry.)
  const handle = await open(configPath, 'r');
  let source: string;
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile() || metadata.size > MAX_CONFIG_BYTES) {
      throw new CapacitorAriadaError('CONFIG_INVALID', `Capacitor config must be a file no larger than ${MAX_CONFIG_BYTES} bytes`, { configPath, size: metadata.size });
    }
    source = await handle.readFile('utf8');
  }
  finally {
    await handle.close();
  }
  if (configPath.endsWith('.json')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(source);
    }
    catch (error) {
      throw new CapacitorAriadaError('CONFIG_INVALID', 'Invalid capacitor.config.json', {
        configPath,
        cause: error instanceof Error ? error.message : String(error),
      });
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new CapacitorAriadaError('CONFIG_INVALID', 'capacitor.config.json must contain an object');
    }
    return extractConfigValues(parsed as Record<string, StaticValue>, configPath);
  }
  return extractConfigValues(parseTypeScriptObject(source), configPath);
}

async function resolveWebBundle(projectRoot: string, webDir: string): Promise<string> {
  const resolvedWebDir = await resolveExistingPathInside(projectRoot, webDir, 'webDir');
  const metadata = await stat(resolvedWebDir);
  if (!metadata.isDirectory()) {
    throw new CapacitorAriadaError('WEB_BUNDLE_INVALID', 'webDir must resolve to a directory', {
      webDir: resolvedWebDir,
    });
  }
  const indexPath = resolve(resolvedWebDir, 'index.html');
  try {
    const canonicalIndex = await realpath(indexPath);
    const indexMetadata = await stat(canonicalIndex);
    if (!isPathInside(resolvedWebDir, canonicalIndex) || !indexMetadata.isFile()) {
      throw new Error('index.html is not a regular file inside webDir');
    }
  }
  catch (error) {
    throw new CapacitorAriadaError('WEB_BUNDLE_INVALID', `webDir must contain a regular index.html: ${indexPath}`, { cause: error instanceof Error ? error.message : String(error) });
  }
  return resolvedWebDir;
}

export async function resolveCapacitorTarget(options: ResolveCapacitorTargetOptions = {}): Promise<ResolvedCapacitorTarget> {
  if (options.url !== undefined && options.webDir !== undefined) {
    throw new CapacitorAriadaError('TARGET_INVALID', 'Pass either url or webDir, not both');
  }
  const targetMode = options.target ?? 'auto';
  if (targetMode !== 'auto' && targetMode !== 'webDir' && targetMode !== 'serverUrl') {
    throw new CapacitorAriadaError('TARGET_INVALID', `Unknown target mode: ${String(targetMode)}`);
  }
  const projectRoot = await resolveProjectRoot(options.projectRoot);
  if (options.url !== undefined) {
    if (targetMode === 'webDir') {
      throw new CapacitorAriadaError('TARGET_INVALID', 'target=webDir cannot be combined with url');
    }
    return { kind: 'url', projectRoot, url: normalizeHttpUrl(options.url, 'url') };
  }
  if (options.webDir !== undefined) {
    if (targetMode === 'serverUrl') {
      throw new CapacitorAriadaError('TARGET_INVALID', 'target=serverUrl cannot be combined with webDir');
    }
    return {
      kind: 'webDir',
      projectRoot,
      webDir: await resolveWebBundle(projectRoot, options.webDir),
    };
  }
  const config = await loadCapacitorConfig(projectRoot, options.configPath);
  if ((targetMode === 'auto' || targetMode === 'webDir') && config.webDir !== undefined) {
    return {
      kind: 'webDir',
      projectRoot,
      webDir: await resolveWebBundle(projectRoot, config.webDir),
      configPath: config.configPath,
    };
  }
  if ((targetMode === 'auto' || targetMode === 'serverUrl') && config.serverUrl !== undefined) {
    return {
      kind: 'url',
      projectRoot,
      url: normalizeHttpUrl(config.serverUrl, 'server.url'),
      configPath: config.configPath,
    };
  }
  throw new CapacitorAriadaError('TARGET_INVALID', targetMode === 'serverUrl'
    ? 'The Capacitor config has no static server.url'
    : 'The Capacitor config has no static webDir; pass webDir or url explicitly', { configPath: config.configPath, targetMode });
}
