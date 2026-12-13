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

import { open, realpath, stat } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";
import { basename, dirname, extname, isAbsolute, relative, resolve } from "node:path";

import { WrapperError } from "./errors.js";

export type ResolvedTarget = ResolvedUrlTarget | ResolvedBuildTarget;

export interface ResolvedUrlTarget {
    readonly kind: "url";
    readonly url: string;
}

export interface ResolvedBuildTarget {
    readonly kind: "build-output";
    readonly path: string;
    readonly root: string;
    readonly entryPath: string;
    readonly scanPath: string;
}

export interface TargetInput {
    readonly target?: string;
    readonly buildOutput?: string;
    readonly cwd: string;
}

export interface RunningStaticTarget {
    readonly url: string;
    close(): Promise<void>;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".txt": "text/plain; charset=utf-8",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
};

function isWithin(root: string, candidate: string): boolean {
    const pathFromRoot = relative(root, candidate);
    return (pathFromRoot.length === 0 ||
        (!pathFromRoot.startsWith("..") && !isAbsolute(pathFromRoot)));
}

function resolveUrlTarget(target: string): ResolvedUrlTarget {
    let parsed: URL;
    try {
        parsed = new URL(target);
    }
    catch (error) {
        throw new WrapperError("E_TARGET", "ARIADA_TARGET must be an absolute HTTP(S) URL", { target }, { cause: error });
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new WrapperError("E_TARGET", "ARIADA_TARGET must use http or https", { protocol: parsed.protocol });
    }
    if (parsed.username.length > 0 || parsed.password.length > 0) {
        throw new WrapperError("E_TARGET", "ARIADA_TARGET must not contain embedded credentials");
    }
    parsed.hash = "";
    return { kind: "url", url: parsed.href };
}

async function statBuildOutput(requestedPath: string): Promise<Awaited<ReturnType<typeof stat>>> {
    try {
        return await stat(requestedPath);
    }
    catch (error) {
        throw new WrapperError("E_TARGET", "ARIADA_BUILD_OUTPUT does not exist", { path: requestedPath }, { cause: error });
    }
}

async function resolveDirectoryTarget(requestedPath: string): Promise<ResolvedBuildTarget> {
    const root = await realpath(requestedPath);
    const indexPath = resolve(root, "index.html");
    try {
        const indexInformation = await stat(indexPath);
        if (!indexInformation.isFile())
            throw new Error("index.html is not a file");
    }
    catch (error) {
        throw new WrapperError("E_TARGET", "ARIADA_BUILD_OUTPUT directory must contain index.html", { path: root }, { cause: error });
    }
    return {
        kind: "build-output",
        path: root,
        root,
        entryPath: "index.html",
        scanPath: "/",
    };
}

async function resolveFileTarget(requestedPath: string, information: Awaited<ReturnType<typeof stat>>): Promise<ResolvedBuildTarget> {
    if (!information.isFile() || !/\.html?$/i.test(requestedPath)) {
        throw new WrapperError("E_TARGET", "ARIADA_BUILD_OUTPUT must be an HTML file or a directory with index.html", { path: requestedPath });
    }
    const realFile = await realpath(requestedPath);
    return {
        kind: "build-output",
        path: realFile,
        root: dirname(realFile),
        entryPath: basename(realFile),
        scanPath: `/${encodeURIComponent(basename(realFile))}`,
    };
}

export async function resolveTarget(input: TargetInput): Promise<ResolvedTarget> {
    const target = input.target?.trim();
    const buildOutput = input.buildOutput?.trim();
    if (target && buildOutput) {
        throw new WrapperError("E_TARGET", "Set exactly one of ARIADA_TARGET or ARIADA_BUILD_OUTPUT");
    }
    if (target) {
        return resolveUrlTarget(target);
    }
    if (!buildOutput) {
        throw new WrapperError("E_TARGET", "Set one of ARIADA_TARGET or ARIADA_BUILD_OUTPUT");
    }
    const requestedPath = resolve(input.cwd, buildOutput);
    const information = await statBuildOutput(requestedPath);
    if (information.isDirectory()) {
        return resolveDirectoryTarget(requestedPath);
    }
    return resolveFileTarget(requestedPath, information);
}

function sendStatus(response: ServerResponse, statusCode: number, body: string): void {
    response.writeHead(statusCode, {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
    });
    response.end(body);
}

async function serveRequest(target: ResolvedBuildTarget, requestUrl: string, method: string, response: ServerResponse): Promise<void> {
    if (method !== "GET" && method !== "HEAD") {
        sendStatus(response, 405, "Method not allowed");
        return;
    }
    let pathname: string;
    try {
        pathname = decodeURIComponent(new URL(requestUrl, "http://127.0.0.1").pathname);
    }
    catch {
        sendStatus(response, 400, "Invalid path");
        return;
    }
    const requested = pathname === "/" ? target.entryPath : pathname.slice(1);
    let candidate = resolve(target.root, requested);
    if (!isWithin(target.root, candidate)) {
        sendStatus(response, 403, "Forbidden");
        return;
    }
    try {
        const information = await stat(candidate);
        if (information.isDirectory())
            candidate = resolve(candidate, "index.html");
        const realCandidate = await realpath(candidate);
        if (!isWithin(target.root, realCandidate)) {
            sendStatus(response, 403, "Forbidden");
            return;
        }
        // One open, and both questions asked of the handle: the size in
        // the headers and the bytes served must come from the same opened
        // file, not from a stat of the path followed by a read of the path
        // again. (Recorded divergence from dist/, whose recovered form
        // statted the real path and then streamed it by path; see the
        // release registry.)
        const handle = await open(realCandidate, "r");
        try {
            const fileInformation = await handle.stat();
            if (!fileInformation.isFile()) {
                sendStatus(response, 404, "Not found");
                return;
            }
            const body = method === "HEAD" ? undefined : await handle.readFile();
            response.writeHead(200, {
                "content-type": CONTENT_TYPES[extname(realCandidate).toLowerCase()] ??
                    "application/octet-stream",
                "content-length": fileInformation.size,
                "cache-control": "no-store",
            });
            response.end(body);
        }
        finally {
            await handle.close();
        }
    }
    catch {
        sendStatus(response, 404, "Not found");
    }
}

export async function startStaticTarget(target: ResolvedBuildTarget): Promise<RunningStaticTarget> {
    const server = createServer((request, response) => {
        void serveRequest(target, request.url ?? "/", request.method ?? "GET", response);
    });
    await new Promise<void>((resolveListen, rejectListen) => {
        const onError = (error: Error): void => rejectListen(error);
        server.once("error", onError);
        server.listen(0, "127.0.0.1", () => {
            server.off("error", onError);
            resolveListen();
        });
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
        server.close();
        throw new WrapperError("E_TARGET", "Unable to bind local build-output server");
    }
    return {
        url: `http://127.0.0.1:${address.port}${target.scanPath}`,
        close: async () => new Promise<void>((resolveClose, rejectClose) => {
            server.close((error) => {
                if (error)
                    rejectClose(error);
                else
                    resolveClose();
            });
        }),
    };
}
