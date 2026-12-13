// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/target.js` and `dist/target.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies are
// the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.
//
// RECORDED DIVERGENCE (ask-twice): the compiled `handleRequest` asked about
// the served path twice — `stat(filePath)`, then `readFile(filePath)`. The
// recovered source opens the path once and asks the open handle both
// questions (`handle.stat()`, then `handle.readFile()`), closing it in
// `finally`. Symlinks are still followed (`open` without `O_NOFOLLOW`, as
// `stat`/`readFile` did), a directory still falls through to its
// `index.html` (opened once the same way), and the 404/500 mapping is
// unchanged. This is the one place where the recovered module is not
// token-identical to `dist/target.js`.

import { open, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { ConfigurationError, validateHttpUrl, type ResolvedConfiguration } from "./config.js";

export type TargetSource = "explicit-url" | "railway-public-domain" | "build-output";

export interface ResolvedTarget {
    url: string;
    source: TargetSource;
    buildOutput?: string;
    close: () => Promise<void>;
}

export type BuildOutputServer = (path: string) => Promise<ResolvedTarget>;

export interface TargetDependencies {
    serveBuildOutput?: BuildOutputServer;
}

export async function resolveTarget(config: ResolvedConfiguration, env: NodeJS.ProcessEnv = process.env, dependencies: TargetDependencies = {}): Promise<ResolvedTarget> {
    if (config.url !== undefined) {
        return {
            url: config.url,
            source: "explicit-url",
            close: async () => undefined,
        };
    }
    if (config.buildOutput !== undefined) {
        return (dependencies.serveBuildOutput ?? serveBuildOutput)(config.buildOutput);
    }
    const railwayDomain = cleanDomain(env["RAILWAY_PUBLIC_DOMAIN"]);
    if (railwayDomain !== undefined) {
        const url = railwayDomain.includes("://") ? railwayDomain : `https://${railwayDomain}`;
        return {
            url: validateHttpUrl(url, "RAILWAY_PUBLIC_DOMAIN"),
            source: "railway-public-domain",
            close: async () => undefined,
        };
    }
    throw new ConfigurationError("No scan target: set ARIADA_URL, ARIADA_BUILD_OUTPUT, or RAILWAY_PUBLIC_DOMAIN");
}

export async function serveBuildOutput(path: string): Promise<ResolvedTarget> {
    const entry = await findHtmlEntry(path);
    const root = dirname(entry);
    const entryName = relative(root, entry);
    const server = createServer((request, response) => {
        void handleRequest(root, entryName, request, response);
    });
    await new Promise<void>((resolveListen, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
            server.off("error", reject);
            resolveListen();
        });
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
        await closeServer(server);
        throw new Error("Loopback build-output server did not expose a TCP port");
    }
    return {
        url: `http://127.0.0.1:${address.port}/`,
        source: "build-output",
        buildOutput: entry,
        close: () => closeServer(server),
    };
}

async function findHtmlEntry(path: string): Promise<string> {
    const absolute = isAbsolute(path) ? path : resolve(path);
    let info: Awaited<ReturnType<typeof stat>>;
    try {
        info = await stat(absolute);
    }
    catch (error) {
        throw new ConfigurationError(`Build output does not exist: ${absolute} (${message(error)})`);
    }
    if (info.isFile()) {
        if (extname(absolute).toLowerCase() !== ".html") {
            throw new ConfigurationError(`Build output file must be HTML: ${absolute}`);
        }
        return absolute;
    }
    if (!info.isDirectory()) {
        throw new ConfigurationError(`Build output is not a file or directory: ${absolute}`);
    }
    const candidates = ["index.html", "dist/index.html", "build/index.html", "out/index.html", "public/index.html"];
    for (const candidate of candidates) {
        const entry = join(absolute, candidate);
        try {
            if ((await stat(entry)).isFile())
                return entry;
        }
        catch (error) {
            if (!isMissingFile(error))
                throw error;
        }
    }
    throw new ConfigurationError(`Build output has no HTML entry; checked ${candidates.join(", ")} below ${absolute}`);
}

async function handleRequest(root: string, entryName: string, request: IncomingMessage, response: ServerResponse): Promise<void> {
    try {
        if (request.method !== "GET" && request.method !== "HEAD") {
            response.writeHead(405, { Allow: "GET, HEAD" });
            response.end();
            return;
        }
        const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
        const decoded = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, "");
        const relativePath = decoded === "" ? entryName : decoded;
        let filePath = resolve(root, relativePath);
        if (!isWithin(root, filePath)) {
            response.writeHead(403);
            response.end();
            return;
        }
        let content: Buffer | undefined;
        const firstHandle = await open(filePath);
        try {
            const fileInfo = await firstHandle.stat();
            if (!fileInfo.isDirectory()) {
                content = await firstHandle.readFile();
            }
        }
        finally {
            await firstHandle.close();
        }
        if (content === undefined) {
            filePath = join(filePath, "index.html");
            const handle = await open(filePath);
            try {
                content = await handle.readFile();
            }
            finally {
                await handle.close();
            }
        }
        response.writeHead(200, {
            "Cache-Control": "no-store",
            "Content-Length": String(content.byteLength),
            "Content-Type": contentType(filePath),
        });
        response.end(request.method === "HEAD" ? undefined : content);
    }
    catch (error) {
        response.writeHead(isMissingFile(error) ? 404 : 500);
        response.end();
    }
}

function isWithin(root: string, candidate: string): boolean {
    const normalizedRoot = resolve(root);
    const normalizedCandidate = resolve(candidate);
    return normalizedCandidate === normalizedRoot || normalizedCandidate.startsWith(`${normalizedRoot}${sep}`);
}

function contentType(path: string): string {
    const types: Record<string, string> = {
        ".css": "text/css; charset=utf-8",
        ".gif": "image/gif",
        ".html": "text/html; charset=utf-8",
        ".ico": "image/x-icon",
        ".jpeg": "image/jpeg",
        ".jpg": "image/jpeg",
        ".js": "text/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".png": "image/png",
        ".svg": "image/svg+xml; charset=utf-8",
        ".webp": "image/webp",
    };
    return types[extname(path).toLowerCase()] ?? "application/octet-stream";
}

async function closeServer(server: Server): Promise<void> {
    if (!server.listening)
        return;
    await new Promise<void>((resolveClose, reject) => {
        server.close((error) => (error === undefined ? resolveClose() : reject(error)));
    });
}

function cleanDomain(value: string | undefined): string | undefined {
    const cleaned = value?.trim();
    return cleaned === undefined || cleaned === "" ? undefined : cleaned;
}

function isMissingFile(error: unknown): boolean {
    return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
