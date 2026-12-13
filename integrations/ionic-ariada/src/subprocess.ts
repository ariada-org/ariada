// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/subprocess.js` and `dist/subprocess.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { ProcessInvocation, ProcessResult, ProcessRunner } from "./contracts.js";
import { IonicAriadaError } from "./errors.js";

const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

export class NodeProcessRunner implements ProcessRunner {
  readonly #maxOutputBytes: number;

  constructor(maxOutputBytes: number = DEFAULT_MAX_OUTPUT_BYTES) {
    if (!Number.isSafeInteger(maxOutputBytes) || maxOutputBytes <= 0) {
      throw new IonicAriadaError("INVALID_CONFIG", "maxOutputBytes must be a positive integer");
    }
    this.#maxOutputBytes = maxOutputBytes;
  }

  async run(invocation: ProcessInvocation): Promise<ProcessResult> {
    return await new Promise((resolvePromise, rejectPromise) => {
      const child = spawn(invocation.command, [...invocation.args], {
        cwd: invocation.cwd,
        env: invocation.env,
        signal: invocation.signal,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });
      const stdout: Buffer[] = [];
      const stderr: Buffer[] = [];
      let outputBytes = 0;
      let exceededLimit = false;
      const collect = (destination: Buffer[]) => (chunk: Buffer) => {
        outputBytes += chunk.byteLength;
        if (outputBytes > this.#maxOutputBytes) {
          exceededLimit = true;
          child.kill("SIGKILL");
          return;
        }
        destination.push(chunk);
      };
      child.stdout.on("data", collect(stdout));
      child.stderr.on("data", collect(stderr));
      child.once("error", (cause) => {
        rejectPromise(new IonicAriadaError("SUBPROCESS_FAILED", `Could not start Ariada: ${cause.message}`, { command: invocation.command }, { cause }));
      });
      child.once("close", (exitCode, signal) => {
        if (exceededLimit) {
          rejectPromise(new IonicAriadaError("SUBPROCESS_FAILED", "Ariada output exceeded the 4 MiB safety limit"));
          return;
        }
        resolvePromise({
          exitCode,
          signal,
          stdout: Buffer.concat(stdout).toString("utf8"),
          stderr: Buffer.concat(stderr).toString("utf8"),
        });
      });
    });
  }
}

export function resolveAriadaBinPath(): string {
  const libraryEntry = fileURLToPath(import.meta.resolve("@ariada-org/cli"));
  return resolve(dirname(libraryEntry), "bin.js");
}
