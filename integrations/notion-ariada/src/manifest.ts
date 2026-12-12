// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/manifest.js` and `dist/src/manifest.d.ts`. The
// source this was built from was never committed; the compiled output is
// `tsc` with the types stripped, so the shapes come back from the declaration
// file and the bodies are the compiled ones.

export interface IntegrationManifest {
  name: string;
  version: string;
  provider: "notion";
  source: {
    formats: readonly string[];
    stdin: boolean;
  };
  boundaries: {
    cli: string;
    webhook: string;
    oauth: string;
  };
  requiredEnv: readonly string[];
  optionalEnv: readonly string[];
  dedupe: {
    strategy: "sha256";
    property: "Fingerprint";
    upsert: boolean;
  };
}

export const manifest: IntegrationManifest = {
  name: "ariada-notion-sink",
  version: "0.1.0",
  provider: "notion",
  source: { formats: ["ariada-cli-json", "ariada-webhook"], stdin: true },
  boundaries: { cli: "node dist/cli.js --database <id>", webhook: "POST /webhook", oauth: "GET /oauth/authorize and GET /oauth/callback" },
  requiredEnv: ["NOTION_ACCESS_TOKEN", "NOTION_DATABASE_ID"],
  optionalEnv: ["NOTION_CLIENT_ID", "NOTION_CLIENT_SECRET", "NOTION_REDIRECT_URI", "ARIADA_WEBHOOK_SECRET"],
  dedupe: { strategy: "sha256", property: "Fingerprint", upsert: true }
};
