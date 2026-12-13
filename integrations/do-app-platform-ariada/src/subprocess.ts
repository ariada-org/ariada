// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/subprocess.js` and `dist/subprocess.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { spawn } from "node:child_process";

import { WrapperError } from "./errors.js";

export interface SubprocessRequest {
    readonly command: string;
    readonly args: readonly string[];
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly timeoutMs: number;
}

export interface SubprocessResult {
    readonly exitCode: number | null;
    readonly signal: NodeJS.Signals | null;
    readonly stdout: string;
    readonly stderr: string;
    readonly timedOut: boolean;
}

export type RunSubprocess = (request: SubprocessRequest) => Promise<SubprocessResult>;

export const spawnSubprocess: RunSubprocess = async (request) => new Promise<SubprocessResult>((resolve, reject) => {
    const child = spawn(request.command, [...request.args], {
        cwd: request.cwd,
        env: request.env,
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let timedOut = false;
    let hardKillTimer: ReturnType<typeof setTimeout> | undefined;
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    const timeout = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        hardKillTimer = setTimeout(() => child.kill("SIGKILL"), 5_000);
        hardKillTimer.unref();
    }, request.timeoutMs);
    timeout.unref();
    child.once("error", (error: Error) => {
        clearTimeout(timeout);
        if (hardKillTimer !== undefined)
            clearTimeout(hardKillTimer);
        reject(new WrapperError("E_SUBPROCESS", `Unable to launch Ariada CLI: ${error.message}`, { command: request.command }, { cause: error }));
    });
    child.once("close", (exitCode, signal) => {
        clearTimeout(timeout);
        if (hardKillTimer !== undefined)
            clearTimeout(hardKillTimer);
        resolve({
            exitCode,
            signal,
            stdout: Buffer.concat(stdout).toString("utf8"),
            stderr: Buffer.concat(stderr).toString("utf8"),
            timedOut,
        });
    });
});
