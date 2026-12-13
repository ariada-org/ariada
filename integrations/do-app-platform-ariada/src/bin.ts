#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/bin.js` and `dist/bin.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { loadConfig } from "./config.js";
import { toWrapperErrorPayload } from "./errors.js";
import { runAriadaCheck } from "./runner.js";

async function main(): Promise<number> {
    try {
        const result = await runAriadaCheck(loadConfig());
        process.stdout.write(`${JSON.stringify(result)}\n`);
        return result.exitCode;
    }
    catch (error) {
        process.stderr.write(`${JSON.stringify(toWrapperErrorPayload(error))}\n`);
        return 2;
    }
}

void main().then((exitCode) => {
    process.exitCode = exitCode;
});
