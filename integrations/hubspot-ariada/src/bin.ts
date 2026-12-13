#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/bin.js` and `dist/bin.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { FileReportStore } from './report-store.js';
import { createHubSpotServer } from './server.js';

function requiredEnvironment(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim().length === 0) {
    throw new Error(`${name} is required`);
  }
  return value;
}

function parsePort(value: string | undefined): number {
  const port = Number.parseInt(value ?? '3000', 10);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer from 1 through 65535');
  }
  return port;
}

try {
  const publicOrigin = requiredEnvironment('PUBLIC_ORIGIN');
  const reportStore = new FileReportStore({
    directory: requiredEnvironment('ARIADA_REPORT_DIRECTORY'),
    publicOrigin,
  });
  const server = createHubSpotServer({
    clientSecret: requiredEnvironment('HUBSPOT_CLIENT_SECRET'),
    publicOrigin,
    reportStore,
  });
  const port = parsePort(process.env['PORT']);
  const host = process.env['HOST'] ?? '127.0.0.1';
  server.listen(port, host, () => {
    process.stdout.write(`Ariada HubSpot scan service listening on ${host}:${port}\n`);
  });
}
catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
