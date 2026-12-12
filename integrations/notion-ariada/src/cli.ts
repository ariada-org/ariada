#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/cli.js` and `dist/src/cli.d.ts`. The source this
// was built from was never committed; the compiled output is `tsc` with the
// types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.

import { readFile } from "node:fs/promises";
import { createNotionAdapter } from "./notion.js";
import { loadConfig } from "./config.js";
import { parseAriadaReport } from "./source.js";
import { syncReport } from "./sync.js";

const args = process.argv.slice(2);
const fileIndex = args.indexOf("--file");
const input = fileIndex >= 0 ? await readFile(args[fileIndex + 1], "utf8") : await new Promise<string>((resolve, reject) => { let data = ""; process.stdin.setEncoding("utf8").on("data", chunk => { data += chunk; }).on("end", () => resolve(data)).on("error", reject); });
const config = loadConfig();
const report = parseAriadaReport(JSON.parse(input));
console.log(JSON.stringify(await syncReport(report, config.databaseId, createNotionAdapter(config.accessToken))));
