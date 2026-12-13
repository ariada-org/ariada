// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/target.js` and `dist/target.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open, realpath, stat, type FileHandle } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

import type { IonicAriadaConfig, ResolvedIonicTarget } from "./contracts.js";
import { IonicAriadaError } from "./errors.js";

const CONVENTIONAL_BUILD_DIRS = ["www", "www/browser", "dist", "build"];

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  }
  catch {
    return false;
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  }
  catch {
    return false;
  }
}

function assertContained(projectRoot: string, candidate: string, label: string): void {
  const pathFromRoot = relative(projectRoot, candidate);
  if (pathFromRoot === "" || (!pathFromRoot.startsWith("..") && !isAbsolute(pathFromRoot)))
    return;
  throw new IonicAriadaError("INVALID_CONFIG", `${label} must stay inside the Ionic project root`, {
    projectRoot,
    candidate,
  });
}

async function validateBuildDir(projectRoot: string, candidate: string, source: ResolvedIonicTarget["source"]): Promise<Extract<ResolvedIonicTarget, { kind: "build" }>> {
  if (!(await isDirectory(candidate))) {
    throw new IonicAriadaError("TARGET_NOT_FOUND", `Ionic build directory does not exist: ${candidate}`);
  }
  const realBuildDir = await realpath(candidate);
  assertContained(projectRoot, realBuildDir, "buildDir");
  if (!(await isFile(resolve(realBuildDir, "index.html")))) {
    throw new IonicAriadaError("TARGET_NOT_FOUND", `Ionic build directory has no index.html: ${realBuildDir}`);
  }
  if (source === "explicit-url") {
    throw new IonicAriadaError("INVALID_CONFIG", "An explicit URL cannot identify a build directory");
  }
  return { kind: "build", source, projectRoot, buildDir: realBuildDir };
}

function validateUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  }
  catch (cause) {
    throw new IonicAriadaError("INVALID_CONFIG", `Invalid dev-server URL: ${value}`, undefined, { cause });
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new IonicAriadaError("INVALID_CONFIG", "Dev-server URL must use http or https");
  }
  if (url.username !== "" || url.password !== "") {
    throw new IonicAriadaError("INVALID_CONFIG", "Dev-server URL must not contain credentials");
  }
  return url.href;
}

async function readCapacitorWebDir(configPath: string, required: boolean): Promise<string | undefined> {
  // One open, and both questions asked of the handle: whether the config
  // is a file and the bytes parsed must come from the same opened file,
  // not from a path statted by isFile and then read by path again.
  // (Recorded divergence from dist/, whose recovered form asked the path
  // twice; see the release registry.)
  let handle: FileHandle | undefined;
  try {
    handle = await open(configPath, "r");
  }
  catch {
    if (required)
      throw new IonicAriadaError("TARGET_NOT_FOUND", `Capacitor config does not exist: ${configPath}`);
    return undefined;
  }
  let value: unknown;
  try {
    if (!(await handle.stat()).isFile()) {
      if (required)
        throw new IonicAriadaError("TARGET_NOT_FOUND", `Capacitor config does not exist: ${configPath}`);
      return undefined;
    }
    if (!configPath.endsWith(".json")) {
      throw new IonicAriadaError("INVALID_CONFIG", "Only capacitor.config.json is parsed; set buildDir when using capacitor.config.ts");
    }
    try {
      value = JSON.parse(await handle.readFile("utf8"));
    }
    catch (cause) {
      throw new IonicAriadaError("INVALID_CONFIG", `Capacitor config is not valid JSON: ${configPath}`, undefined, {
        cause,
      });
    }
  }
  finally {
    await handle.close();
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new IonicAriadaError("INVALID_CONFIG", "Capacitor config must be a JSON object");
  }
  const webDir = (value as Record<string, unknown>).webDir;
  if (webDir === undefined && !required)
    return undefined;
  if (typeof webDir !== "string" || webDir.length === 0) {
    throw new IonicAriadaError("INVALID_CONFIG", "Capacitor config webDir must be a non-empty string");
  }
  return webDir;
}

export async function resolveProjectRoot(value: string = process.cwd()): Promise<string> {
  const candidate = resolve(value);
  if (!(await isDirectory(candidate))) {
    throw new IonicAriadaError("TARGET_NOT_FOUND", `Ionic project root does not exist: ${candidate}`);
  }
  return await realpath(candidate);
}

export function resolveContainedProjectPath(projectRoot: string, value: string, label: string): string {
  const candidate = resolve(projectRoot, value);
  assertContained(projectRoot, candidate, label);
  return candidate;
}

export async function resolveIonicTarget(config: IonicAriadaConfig = {}): Promise<ResolvedIonicTarget> {
  const projectRoot = await resolveProjectRoot(config.projectRoot);
  const targetSelectors = [config.url, config.buildDir, config.capacitorConfig].filter((value) => value !== undefined);
  if (targetSelectors.length > 1) {
    throw new IonicAriadaError("INVALID_CONFIG", "Set only one of url, buildDir, or capacitorConfig");
  }
  if (config.url !== undefined) {
    return { kind: "url", source: "explicit-url", projectRoot, url: validateUrl(config.url) };
  }
  if (config.buildDir !== undefined) {
    const buildDir = resolveContainedProjectPath(projectRoot, config.buildDir, "buildDir");
    return await validateBuildDir(projectRoot, buildDir, "explicit-build-dir");
  }
  const explicitCapacitorConfig = config.capacitorConfig !== undefined;
  const capacitorConfig = resolveContainedProjectPath(projectRoot, config.capacitorConfig ?? "capacitor.config.json", "capacitorConfig");
  const webDir = await readCapacitorWebDir(capacitorConfig, explicitCapacitorConfig);
  if (webDir !== undefined) {
    const buildDir = resolveContainedProjectPath(projectRoot, webDir, "Capacitor webDir");
    return await validateBuildDir(projectRoot, buildDir, "capacitor-webdir");
  }
  const candidates: string[] = [];
  for (const conventionalDir of CONVENTIONAL_BUILD_DIRS) {
    const candidate = resolve(projectRoot, conventionalDir);
    if (await isFile(resolve(candidate, "index.html")))
      candidates.push(await realpath(candidate));
  }
  const uniqueCandidates = [...new Set(candidates)];
  if (uniqueCandidates.length === 1 && uniqueCandidates[0] !== undefined) {
    return await validateBuildDir(projectRoot, uniqueCandidates[0], "conventional");
  }
  if (uniqueCandidates.length > 1) {
    throw new IonicAriadaError("TARGET_AMBIGUOUS", "Multiple Ionic web builds were found; set buildDir explicitly", { candidates: uniqueCandidates });
  }
  throw new IonicAriadaError("TARGET_NOT_FOUND", "No rendered Ionic web build found; set url, buildDir, or capacitor.config.json webDir", { searched: CONVENTIONAL_BUILD_DIRS });
}
