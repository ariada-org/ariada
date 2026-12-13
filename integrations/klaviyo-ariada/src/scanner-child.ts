// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner-child.js` and `dist/scanner-child.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

import { run as runAriadaCli } from '@ariada-org/cli';
// This process owns no scan logic. The public Ariada CLI dispatcher invokes its
// scanner and preserves Ariada's exit-code and scan.json contracts.
process.exitCode = await runAriadaCli(process.argv.slice(2));
