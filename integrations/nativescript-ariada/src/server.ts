// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/server.js` and `dist/server.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open, realpath, stat, type FileHandle } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";

import { NativeScriptAriadaError } from "./errors.js";
import type { WebViewHtmlSource } from "./types.js";

export interface PreparedWebViewSource {
  readonly url: string;
  close(): Promise<void>;
}

const MIME_TYPES: Readonly<Record<string, string | undefined>> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".htm": "text/html; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function isContained(root: string, candidate: string): boolean {
  const pathFromRoot = relative(root, candidate);
  return pathFromRoot === "" || (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== ".." && !isAbsolute(pathFromRoot));
}

function ensureContained(root: string, candidate: string, label: string): void {
  if (!isContained(root, candidate)) {
    throw new NativeScriptAriadaError("SOURCE_OUTSIDE_ROOT", `${label} resolves outside the configured serving root`, {
      details: { root, candidate },
    });
  }
}

function ensureHtml(path: string): void {
  if (![".html", ".htm"].includes(extname(path).toLowerCase())) {
    throw new NativeScriptAriadaError("SOURCE_INVALID", "NativeScript WebView file source must be an .html or .htm file", {
      details: { path },
    });
  }
}

function send(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, {
    "cache-control": "no-store",
    "content-type": "text/plain; charset=utf-8",
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  });
  response.end(message);
}

function validHost(request: IncomingMessage): boolean {
  const host = request.headers.host;
  return host === "127.0.0.1" || host?.startsWith("127.0.0.1:") === true;
}

async function serveStaticFile(request: IncomingMessage, response: ServerResponse, root: string, pathname: string): Promise<void> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  }
  catch {
    send(response, 400, "Invalid URL encoding\n");
    return;
  }
  const segments = decoded.split("/").filter(Boolean);
  if (segments.length === 0 || segments.some((segment) => segment === "." || segment === ".." || segment.includes("\\") || segment.includes("\0"))) {
    send(response, 404, "Not found\n");
    return;
  }
  const candidate = resolve(root, ...segments);
  if (!isContained(root, candidate)) {
    send(response, 403, "Forbidden\n");
    return;
  }
  let resolvedFile: string;
  try {
    resolvedFile = await realpath(candidate);
  }
  catch {
    send(response, 404, "Not found\n");
    return;
  }
  if (!isContained(root, resolvedFile)) {
    send(response, 403, "Forbidden\n");
    return;
  }
  // One open, and both questions asked of the handle: whether this is a
  // file, its size for the length header, and the bytes served must come
  // from the same opened file, not from a path stated in one breath and
  // streamed by path again in the next. (Recorded divergence from dist/,
  // whose recovered form asked the path twice; see the release registry.)
  let handle: FileHandle | undefined;
  try {
    handle = await open(resolvedFile, "r");
    const fileStats = await handle.stat();
    if (!fileStats.isFile()) {
      send(response, 404, "Not found\n");
      return;
    }
    const body = request.method === "HEAD" ? undefined : await handle.readFile();
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-length": fileStats.size,
      "content-type": MIME_TYPES[extname(resolvedFile).toLowerCase()] ?? "application/octet-stream",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : body);
  }
  finally {
    await handle?.close();
  }
}

async function listen(server: Server): Promise<number> {
  return new Promise((resolvePort, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      const address = server.address();
      if (!address) {
        reject(new Error("Server did not expose a listening address"));
        return;
      }
      resolvePort((address as { readonly port: number }).port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolveClose, reject) => {
    server.close((error) => (error ? reject(error) : resolveClose()));
    server.closeAllConnections();
  });
}

async function createLocalServer(options: {
  readonly inlineHtml?: string;
  readonly root?: string;
  readonly entryRoute: string;
}): Promise<PreparedWebViewSource> {
  const server = createServer((request, response) => {
    void (async () => {
      if (!validHost(request)) {
        send(response, 421, "Misdirected request\n");
        return;
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("allow", "GET, HEAD");
        send(response, 405, "Method not allowed\n");
        return;
      }
      const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
      if (options.inlineHtml !== undefined && (requestUrl.pathname === "/" || requestUrl.pathname === options.entryRoute)) {
        const body = Buffer.from(options.inlineHtml, "utf8");
        response.writeHead(200, {
          "cache-control": "no-store",
          "content-length": body.byteLength,
          "content-type": "text/html; charset=utf-8",
          "referrer-policy": "no-referrer",
          "x-content-type-options": "nosniff",
        });
        response.end(request.method === "HEAD" ? undefined : body);
        return;
      }
      if (options.root) {
        await serveStaticFile(request, response, options.root, requestUrl.pathname);
        return;
      }
      send(response, 404, "Not found\n");
    })().catch((cause) => {
      if (!response.headersSent)
        send(response, 500, "Local server error\n");
      else
        response.destroy(cause instanceof Error ? cause : undefined);
    });
  });
  try {
    const port = await listen(server);
    let closed = false;
    return {
      url: `http://127.0.0.1:${port}${options.entryRoute}`,
      async close() {
        if (closed)
          return;
        closed = true;
        await closeServer(server);
      },
    };
  }
  catch (cause) {
    server.closeAllConnections();
    throw new NativeScriptAriadaError("SERVER_FAILED", "Unable to start the loopback HTML server", { cause });
  }
}

function validateLoopbackUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  }
  catch (cause) {
    throw new NativeScriptAriadaError("UNSAFE_URL", "WebView URL is not parseable", { cause, details: { url: raw } });
  }
  const loopbackHosts = new Set(["127.0.0.1", "::1", "[::1]", "localhost"]);
  if ((url.protocol !== "http:" && url.protocol !== "https:") ||
    !loopbackHosts.has(url.hostname) ||
    url.username !== "" ||
    url.password !== "") {
    throw new NativeScriptAriadaError("UNSAFE_URL", "Only credential-free http(s) loopback URLs are accepted for a served WebView source", { details: { url: raw } });
  }
  return url.href;
}

export async function prepareWebViewSource(source: WebViewHtmlSource, cwd: string = process.cwd()): Promise<PreparedWebViewSource> {
  if (source.type === "url") {
    return { url: validateLoopbackUrl(source.url), close: async () => undefined };
  }
  if (source.type === "inline") {
    if (source.html.trim().length === 0) {
      throw new NativeScriptAriadaError("SOURCE_INVALID", "Inline WebView HTML must not be empty");
    }
    const root = source.assetsRoot ? await realpath(resolve(cwd, source.assetsRoot)) : undefined;
    return createLocalServer({ inlineHtml: source.html, ...(root ? { root } : {}), entryRoute: "/index.html" });
  }
  const configuredPath = resolve(cwd, source.path);
  ensureHtml(configuredPath);
  const entry = await realpath(configuredPath);
  const entryStats = await stat(entry);
  if (!entryStats.isFile()) {
    throw new NativeScriptAriadaError("SOURCE_INVALID", "Configured WebView source is not a regular file", {
      details: { path: configuredPath },
    });
  }
  const root = await realpath(resolve(cwd, source.rootDirectory ?? dirname(configuredPath)));
  ensureContained(root, entry, "WebView HTML file");
  const entryRoute = `/${relative(root, entry).split(sep).map(encodeURIComponent).join("/")}`;
  return createLocalServer({ root, entryRoute });
}
