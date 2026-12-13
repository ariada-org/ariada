// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/subprocess.js` and `dist/subprocess.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.

import { spawn } from "node:child_process";

export interface AriadaInvocation {
    command: string;
    args: string[];
    cwd: string;
    env?: NodeJS.ProcessEnv;
}

export interface ExecutionResult {
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    stdout: string;
    stderr: string;
}

export type Execute = (invocation: AriadaInvocation) => Promise<ExecutionResult>;

export const executeSubprocess: Execute = async (invocation) => new Promise((resolveExecution, reject) => {
    const child = spawn(invocation.command, invocation.args, {
        cwd: invocation.cwd,
        env: invocation.env ?? process.env,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let settled = false;
    child.stdout.on("data", (chunk) => {
        stdout.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    child.stderr.on("data", (chunk) => {
        stderr.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    child.once("error", (error) => {
        if (settled)
            return;
        settled = true;
        reject(error);
    });
    child.once("close", (exitCode, signal) => {
        if (settled)
            return;
        settled = true;
        resolveExecution({
            exitCode,
            signal,
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8"),
        });
    });
});
