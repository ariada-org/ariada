// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/webhook.js` and `dist/src/webhook.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { parseAriadaReport } from "./source.js";
import { syncReport } from "./sync.js";
import type { NotionAdapter } from "./types.js";

export function verifySignature(body: string, signature: string | undefined, secret: string): boolean {
  if (!signature)
    return false;
  const expected = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createWebhookServer(databaseId: string, adapter: NotionAdapter, secret?: string, port = 8787) {
  const server = createServer((request, response) => {
    if (request.method !== "POST" || request.url !== "/webhook") {
      response.writeHead(404).end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on("data", chunk => chunks.push(Buffer.from(chunk)));
    request.on("end", () => void (async () => {
      const body = Buffer.concat(chunks).toString("utf8");
      const signature = request.headers["x-ariada-signature"];
      if (secret && !verifySignature(body, typeof signature === "string" ? signature : undefined, secret)) {
        response.writeHead(401).end("invalid signature");
        return;
      }
      try {
        const result = await syncReport(parseAriadaReport(JSON.parse(body)), databaseId, adapter);
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
      }
      catch (error) {
        response.writeHead(400).end(error instanceof Error ? error.message : "invalid report");
      }
    })());
  });
  return { server, listen: () => server.listen(port) };
}
