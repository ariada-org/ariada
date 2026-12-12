// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { NativeScriptAriadaError } from "./errors.js";
import type { AriadaOptions, NativeScriptAriadaOptions, WebViewHtmlSource } from "./types.js";

function invalid(path: string, expectation: string): never {
  throw new NativeScriptAriadaError("CONFIG_INVALID", `Invalid config at ${path}: ${expectation}`, {
    details: { path, expectation },
  });
}

function objectValue(value: unknown, path: string, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return invalid(path, "expected an object");
  const object = value as Record<string, unknown>;
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(object))
    if (!allowed.has(key))
      invalid(`${path}.${key}`, "unexpected property");
  for (const key of required)
    if (!Object.hasOwn(object, key))
      invalid(`${path}.${key}`, "missing required property");
  return object;
}

function text(value: unknown, path: string): string {
  if (typeof value !== "string" || value.length === 0)
    return invalid(path, "expected a non-empty string");
  return value;
}

function optionalText(object: Record<string, unknown>, key: string, path: string): string | undefined {
  return object[key] === undefined ? undefined : text(object[key], `${path}.${key}`);
}

function positiveInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0)
    return invalid(path, "expected a positive integer");
  return value;
}

function member<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T))
    return invalid(path, `expected one of: ${allowed.join(", ")}`);
  return value as T;
}

async function parseSource(value: unknown, baseDirectory: string): Promise<WebViewHtmlSource> {
  const discriminated = objectValue(value, "$.source", ["type"], ["path", "rootDirectory", "assetsRoot", "url"]);
  const type = member(discriminated.type, ["file", "inline-file", "url"], "$.source.type");
  if (type === "url") {
    const object = objectValue(value, "$.source", ["type", "url"]);
    return { type: "url", url: text(object.url, "$.source.url") };
  }
  if (type === "file") {
    const object = objectValue(value, "$.source", ["type", "path"], ["rootDirectory"]);
    const rootDirectory = optionalText(object, "rootDirectory", "$.source");
    return {
      type: "file",
      path: resolve(baseDirectory, text(object.path, "$.source.path")),
      ...(rootDirectory === undefined ? {} : { rootDirectory: resolve(baseDirectory, rootDirectory) }),
    };
  }
  const object = objectValue(value, "$.source", ["type", "path"], ["assetsRoot"]);
  const htmlPath = resolve(baseDirectory, text(object.path, "$.source.path"));
  const assetsRoot = optionalText(object, "assetsRoot", "$.source");
  let html: string;
  try {
    html = await readFile(htmlPath, "utf8");
  }
  catch (cause) {
    throw new NativeScriptAriadaError("CONFIG_INVALID", `Unable to read inline WebView HTML fixture: ${htmlPath}`, {
      cause,
      details: { path: htmlPath },
    });
  }
  return {
    type: "inline",
    html,
    ...(assetsRoot === undefined ? {} : { assetsRoot: resolve(baseDirectory, assetsRoot) }),
  };
}

function parseAriada(value: unknown): AriadaOptions {
  const object = objectValue(value, "$.ariada", [], ["browser", "severityThreshold", "timeoutMs", "maxOutputBytes"]);
  const browser = object.browser === undefined
    ? undefined
    : member(object.browser, ["chromium", "firefox", "webkit"], "$.ariada.browser");
  const severityThreshold = object.severityThreshold === undefined
    ? undefined
    : member(object.severityThreshold, ["critical", "serious", "moderate", "minor"], "$.ariada.severityThreshold");
  const timeoutMs = object.timeoutMs === undefined ? undefined : positiveInteger(object.timeoutMs, "$.ariada.timeoutMs");
  const maxOutputBytes = object.maxOutputBytes === undefined ? undefined : positiveInteger(object.maxOutputBytes, "$.ariada.maxOutputBytes");
  return {
    ...(browser === undefined ? {} : { browser }),
    ...(severityThreshold === undefined ? {} : { severityThreshold }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
    ...(maxOutputBytes === undefined ? {} : { maxOutputBytes }),
  };
}

export async function loadConfig(configPath: string): Promise<NativeScriptAriadaOptions> {
  const absolutePath = resolve(configPath);
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(absolutePath, "utf8"));
  }
  catch (cause) {
    throw new NativeScriptAriadaError("CONFIG_INVALID", `Unable to read config JSON: ${absolutePath}`, {
      cause,
      details: { path: absolutePath },
    });
  }
  const object = objectValue(raw, "$", ["source"], ["$schema", "ariada", "outputDirectory"]);
  if (object.$schema !== undefined)
    text(object.$schema, "$.$schema");
  const source = await parseSource(object.source, dirname(absolutePath));
  const ariada = object.ariada === undefined ? undefined : parseAriada(object.ariada);
  const outputDirectory = optionalText(object, "outputDirectory", "$");
  return {
    source,
    cwd: dirname(absolutePath),
    ...(ariada === undefined ? {} : { ariada }),
    ...(outputDirectory === undefined ? {} : { outputDirectory: resolve(dirname(absolutePath), outputDirectory) }),
  };
}
