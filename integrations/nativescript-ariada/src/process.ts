// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/process.js` and `dist/process.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from "node:child_process";

import { NativeScriptAriadaError } from "./errors.js";
import type { ProcessRequest, ProcessResult, ProcessRunner } from "./types.js";

export type SpawnFunction = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess;

export function createNodeProcessRunner(spawn: SpawnFunction = nodeSpawn): ProcessRunner {
  return {
    run(request: ProcessRequest): Promise<ProcessResult> {
      return new Promise((resolve, reject) => {
        let child: ChildProcess;
        try {
          child = spawn(request.command, request.args, {
            cwd: request.cwd,
            env: request.env ?? process.env,
            shell: false,
            stdio: ["ignore", "pipe", "pipe"],
            windowsHide: true,
          });
        }
        catch (cause) {
          reject(new NativeScriptAriadaError("PROCESS_SPAWN_FAILED", `Unable to start Ariada executable: ${request.command}`, { cause, details: { command: request.command } }));
          return;
        }
        let settled = false;
        let outputBytes = 0;
        const stdout: Buffer[] = [];
        const stderr: Buffer[] = [];
        const finish = (callback: () => void): void => {
          if (settled)
            return;
          settled = true;
          clearTimeout(timer);
          callback();
        };
        const collect = (target: Buffer[], chunk: Buffer | string): void => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
          outputBytes += buffer.byteLength;
          if (outputBytes > request.maxOutputBytes) {
            child.kill("SIGKILL");
            finish(() => reject(new NativeScriptAriadaError("PROCESS_OUTPUT_LIMIT", `Ariada output exceeded ${request.maxOutputBytes} bytes`, { details: { maxOutputBytes: request.maxOutputBytes } })));
            return;
          }
          target.push(buffer);
        };
        child.stdout?.on("data", (chunk) => collect(stdout, chunk));
        child.stderr?.on("data", (chunk) => collect(stderr, chunk));
        child.once("error", (cause) => finish(() => reject(new NativeScriptAriadaError("PROCESS_SPAWN_FAILED", `Unable to run Ariada executable: ${request.command}`, { cause, details: { command: request.command } }))));
        child.once("close", (exitCode, signal) => finish(() => resolve({
          exitCode,
          signal,
          stdout: Buffer.concat(stdout).toString("utf8"),
          stderr: Buffer.concat(stderr).toString("utf8"),
        })));
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          finish(() => reject(new NativeScriptAriadaError("PROCESS_TIMEOUT", `Ariada process exceeded ${request.timeoutMs} ms`, { details: { timeoutMs: request.timeoutMs } })));
        }, request.timeoutMs);
        timer.unref();
      });
    },
  };
}
