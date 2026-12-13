// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/static-server.js` and `dist/static-server.d.ts`. The
// source this was built from was never committed; the compiled output is
// `tsc` with the types stripped, so the shapes come back from the declaration
// file and the bodies are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { open, realpath, stat, type FileHandle } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { extname, isAbsolute, relative, resolve } from "node:path";

import { IonicAriadaError } from "./errors.js";

export interface RunningIonicServer {
  readonly url: string;
  close(): Promise<void>;
}

const LOOPBACK_HOST = "127.0.0.1";
const MIME_TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

function isContained(root: string, candidate: string): boolean {
  const fromRoot = relative(root, candidate);
  return fromRoot === "" || (!fromRoot.startsWith("..") && !isAbsolute(fromRoot));
}

async function resolveRequestFile(root: string, requestUrl: string): Promise<string | undefined> {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(requestUrl, `http://${LOOPBACK_HOST}`).pathname);
  }
  catch {
    return undefined;
  }
  if (pathname.includes("\0"))
    return undefined;
  let candidate = resolve(root, pathname.replace(/^\/+/, "") || "index.html");
  if (!isContained(root, candidate))
    return undefined;
  try {
    if ((await stat(candidate)).isDirectory())
      candidate = resolve(candidate, "index.html");
  }
  catch {
    if (extname(pathname) !== "")
      return undefined;
    candidate = resolve(root, "index.html");
  }
  try {
    const actual = await realpath(candidate);
    return isContained(root, actual) && (await stat(actual)).isFile() ? actual : undefined;
  }
  catch {
    return undefined;
  }
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    server.close((error) => (error === undefined ? resolvePromise() : rejectPromise(error)));
  });
}

export async function serveIonicBuild(buildDir: string, port: number = 0): Promise<RunningIonicServer> {
  if (!Number.isSafeInteger(port) || port < 0 || port > 65_535) {
    throw new IonicAriadaError("INVALID_CONFIG", "port must be an integer from 0 through 65535");
  }
  const root = await realpath(buildDir);
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }
      const file = await resolveRequestFile(root, request.url ?? "/");
      if (file === undefined) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found\n");
        return;
      }
      // One open, and both questions asked of the handle: whether this is
      // a file and the bytes served must come from the same opened file,
      // not from a path statted in resolveRequestFile and then streamed by
      // path again. (Recorded divergence from dist/, whose recovered form
      // streamed the path after stating it; see the release registry.)
      let handle: FileHandle | undefined;
      try {
        handle = await open(file, "r");
        if (!(await handle.stat()).isFile()) {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found\n");
          return;
        }
        const body = request.method === "HEAD" ? undefined : await handle.readFile();
        response.writeHead(200, {
          "Cache-Control": "no-store",
          "Content-Type": MIME_TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        });
        response.end(body);
      }
      finally {
        await handle?.close();
      }
    })().catch((cause) => {
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end("Server error\n");
      server.emit("clientError", cause);
    });
  });
  await new Promise<void>((resolvePromise, rejectPromise) => {
    server.once("error", rejectPromise);
    server.listen(port, LOOPBACK_HOST, () => {
      server.off("error", rejectPromise);
      resolvePromise();
    });
  }).catch((cause) => {
    throw new IonicAriadaError("SERVER_FAILED", "Could not start the loopback Ionic server", undefined, { cause });
  });
  const address = server.address();
  if (address === null || typeof address === "string") {
    await closeServer(server);
    throw new IonicAriadaError("SERVER_FAILED", "Loopback server did not expose a TCP address");
  }
  return {
    url: `http://${LOOPBACK_HOST}:${address.port}/`,
    close: async () => await closeServer(server),
  };
}
