// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/config.js` and `dist/src/config.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

export interface Config {
  accessToken: string;
  databaseId: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri: string;
  webhookSecret?: string;
  port: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const required = (name: string): string => {
    const value = env[name];
    if (!value)
      throw new Error(`Missing required environment variable: ${name}`);
    return value;
  };
  return {
    accessToken: required("NOTION_ACCESS_TOKEN"), databaseId: required("NOTION_DATABASE_ID"),
    clientId: env.NOTION_CLIENT_ID, clientSecret: env.NOTION_CLIENT_SECRET,
    redirectUri: env.NOTION_REDIRECT_URI ?? "http://localhost:8787/oauth/callback",
    webhookSecret: env.ARIADA_WEBHOOK_SECRET, port: Number(env.PORT ?? 8787)
  };
}
