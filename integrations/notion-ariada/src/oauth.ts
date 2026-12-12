// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/oauth.js` and `dist/src/oauth.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

export function notionAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: "code", owner: "user", state });
  return `https://api.notion.com/v1/oauth/authorize?${params}`;
}

export async function exchangeNotionCode(code: string, clientId: string, clientSecret: string, redirectUri: string, fetchImpl: typeof fetch = fetch): Promise<{
  access_token: string;
  workspace_id: string;
}> {
  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const response = await fetchImpl("https://api.notion.com/v1/oauth/token", { method: "POST", headers: { Authorization: `Basic ${credentials}`, "Content-Type": "application/json" }, body: JSON.stringify({ grant_type: "authorization_code", code, redirect_uri: redirectUri }) });
  if (!response.ok)
    throw new Error(`Notion OAuth failed with HTTP ${response.status}`);
  const body = await response.json();
  if (!body.access_token || !body.workspace_id)
    throw new Error("Notion OAuth response is missing token or workspace");
  return { access_token: body.access_token, workspace_id: body.workspace_id };
}
