// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/config.js` and `dist/config.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { BROWSERS, MODES, SEVERITIES, type IonicAriadaConfig } from "./contracts.js";
import { IonicAriadaError } from "./errors.js";

const CONFIG_KEYS = [
  "$schema",
  "mode",
  "projectRoot",
  "url",
  "buildDir",
  "capacitorConfig",
  "outputDir",
  "browser",
  "severityThreshold",
  "timeoutMs",
  "port",
];

function optionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value === undefined)
    return undefined;
  if (typeof value !== "string" || value.length === 0) {
    throw new IonicAriadaError("INVALID_CONFIG", `${key} must be a non-empty string`);
  }
  return value;
}

function enumValue<T extends string>(value: unknown, values: readonly T[], key: string): T | undefined {
  if (value === undefined)
    return undefined;
  if (typeof value !== "string" || !values.includes(value as T)) {
    throw new IonicAriadaError("INVALID_CONFIG", `${key} must be one of: ${values.join(", ")}`);
  }
  return value as T;
}

function optionalInteger(record: Record<string, unknown>, key: string, minimum: number, maximum: number): number | undefined {
  const value: unknown = record[key];
  if (value === undefined)
    return undefined;
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) {
    throw new IonicAriadaError("INVALID_CONFIG", `${key} must be an integer from ${minimum} through ${maximum}`);
  }
  return value as number;
}

export function parseIonicAriadaConfig(text: string, baseDir: string = process.cwd()): IonicAriadaConfig {
  let value: unknown;
  try {
    value = JSON.parse(text);
  }
  catch (cause) {
    throw new IonicAriadaError("INVALID_CONFIG", "Ionic Ariada config is not valid JSON", undefined, { cause });
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new IonicAriadaError("INVALID_CONFIG", "Ionic Ariada config must be a JSON object");
  }
  const record = value as Record<string, unknown>;
  const unexpected = Object.keys(record).filter((key) => !CONFIG_KEYS.includes(key));
  if (unexpected.length > 0) {
    throw new IonicAriadaError("INVALID_CONFIG", `Unknown config key(s): ${unexpected.join(", ")}`);
  }
  const projectRoot = optionalString(record, "projectRoot");
  return {
    mode: enumValue(record.mode, MODES, "mode"),
    projectRoot: resolve(baseDir, projectRoot ?? "."),
    url: optionalString(record, "url"),
    buildDir: optionalString(record, "buildDir"),
    capacitorConfig: optionalString(record, "capacitorConfig"),
    outputDir: optionalString(record, "outputDir"),
    browser: enumValue(record.browser, BROWSERS, "browser"),
    severityThreshold: enumValue(record.severityThreshold, SEVERITIES, "severityThreshold"),
    timeoutMs: optionalInteger(record, "timeoutMs", 1, 600_000),
    port: optionalInteger(record, "port", 0, 65_535),
  };
}

export async function loadIonicAriadaConfig(filePath: string): Promise<IonicAriadaConfig> {
  const absolutePath = resolve(filePath);
  let text: string;
  try {
    text = await readFile(absolutePath, "utf8");
  }
  catch (cause) {
    throw new IonicAriadaError("INVALID_CONFIG", `Could not read config: ${absolutePath}`, undefined, { cause });
  }
  return parseIonicAriadaConfig(text, dirname(absolutePath));
}
