// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/target.js` and `dist/target.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve, sep, win32 } from 'node:path';

import { ElectronAriadaError } from './errors.js';

export interface RendererUrlTarget {
  readonly kind: 'url';
  readonly url: string;
}

export interface RendererPathTarget {
  readonly kind: 'path';
  readonly requestedPath: string;
  readonly rootDir: string;
  readonly entryFile: string;
  readonly entryUrlPath: string;
}

export type ResolvedRendererTarget = RendererUrlTarget | RendererPathTarget;

export function isPathInside(root: string, candidate: string): boolean {
  const fromRoot = relative(root, candidate);
  return (
    fromRoot === '' ||
    (!fromRoot.startsWith(`..${sep}`) && fromRoot !== '..' && !isAbsolute(fromRoot))
  );
}

function assertUsablePath(value: string, label: string): void {
  if (value.length === 0 || value.includes('\0') || win32.isAbsolute(value)) {
    throw new ElectronAriadaError('TARGET_INVALID', `${label} must be a non-empty local path`, {
      value,
    });
  }
}

export async function resolveProjectRoot(value?: string): Promise<string> {
  const requested = resolve(value ?? process.cwd());
  try {
    const root = await realpath(requested);
    if (!(await stat(root)).isDirectory()) throw new Error('not a directory');
    return root;
  }
  catch (error) {
    throw new ElectronAriadaError('TARGET_INVALID', `Electron project root is not an accessible directory: ${requested}`, { cause: error instanceof Error ? error.message : String(error) });
  }
}

export function resolveProjectPath(projectRoot: string, value: string, label: string): string {
  assertUsablePath(value, label);
  const candidate = resolve(projectRoot, value);
  if (!isPathInside(projectRoot, candidate)) {
    throw new ElectronAriadaError('PATH_OUTSIDE_PROJECT', `${label} must stay inside the Electron project root`, { projectRoot, value });
  }
  return candidate;
}

export async function realProjectPath(projectRoot: string, value: string, label: string): Promise<string> {
  const candidate = resolveProjectPath(projectRoot, value, label);
  try {
    const canonical = await realpath(candidate);
    if (!isPathInside(projectRoot, canonical)) {
      throw new ElectronAriadaError('PATH_OUTSIDE_PROJECT', `${label} resolves through a symlink outside the Electron project root`, { projectRoot, value });
    }
    return canonical;
  }
  catch (error) {
    if (error instanceof ElectronAriadaError) throw error;
    throw new ElectronAriadaError('TARGET_INVALID', `${label} does not exist: ${candidate}`, {
      cause: error instanceof Error ? error.message : String(error),
    });
  }
}

export function normalizeRendererUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  }
  catch {
    throw new ElectronAriadaError('TARGET_INVALID', 'rendererUrl is not a valid URL', { value });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ElectronAriadaError('TARGET_INVALID', 'rendererUrl must use http or https', {
      value,
    });
  }
  if (parsed.username || parsed.password) {
    throw new ElectronAriadaError('TARGET_INVALID', 'rendererUrl must not contain credentials', {
      value,
    });
  }
  return parsed.href;
}

export async function resolveRendererPathTarget(projectRoot: string, value: string): Promise<RendererPathTarget> {
  const requestedPath = await realProjectPath(projectRoot, value, 'rendererPath');
  const metadata = await stat(requestedPath);
  let rootDir: string;
  let entryFile: string;
  if (metadata.isDirectory()) {
    rootDir = requestedPath;
    entryFile = resolve(rootDir, 'index.html');
  }
  else if (metadata.isFile() && basename(requestedPath).toLowerCase() === 'index.html') {
    rootDir = dirname(requestedPath);
    entryFile = requestedPath;
  }
  else {
    throw new ElectronAriadaError('TARGET_INVALID', 'rendererPath must be a renderer output directory or an index.html file', { rendererPath: requestedPath });
  }
  try {
    const canonicalEntry = await realpath(entryFile);
    if (!(await stat(canonicalEntry)).isFile() || !isPathInside(rootDir, canonicalEntry)) {
      throw new Error('entry is not a contained file');
    }
    entryFile = canonicalEntry;
  }
  catch (error) {
    throw new ElectronAriadaError('TARGET_INVALID', `Renderer index.html is missing or unsafe: ${entryFile}`, { cause: error instanceof Error ? error.message : String(error) });
  }
  return {
    kind: 'path',
    requestedPath,
    rootDir,
    entryFile,
    entryUrlPath: `/${encodeURIComponent(basename(entryFile))}`,
  };
}
