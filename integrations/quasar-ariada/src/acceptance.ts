// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/acceptance.js` and `dist/acceptance.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AriadaInvocationError } from './errors.js';
import { runQuasarAriada } from './integration.js';
const MISSING_BROWSER = /executable doesn't exist|browserType\.launch|playwright install|browser executable/i;
export async function runAcceptance(): Promise<'passed' | 'skipped'> {
    const fixture = fileURLToPath(new URL('../test/fixtures/quasar-app/', import.meta.url));
    const projectRoot = await mkdtemp(resolve(tmpdir(), 'quasar-ariada-acceptance-'));
    try {
        await cp(fixture, projectRoot, { recursive: true });
        const result = await runQuasarAriada({
            projectRoot,
            outputDir: 'dist/spa',
            mode: 'report',
            reportDir: '.ariada/acceptance',
            configFile: false,
        });
        if (result.findingCount < 1)
            throw new Error('Actual Ariada CLI returned no findings for the invalid fixture');
        process.stdout.write(`${JSON.stringify({ acceptance: 'passed', findingCount: result.findingCount, cliExitCode: result.cliExitCode })}\n`);
        return 'passed';
    }
    catch (error) {
        if (error instanceof AriadaInvocationError && MISSING_BROWSER.test(`${error.message}\n${error.stderr}`)) {
            if (process.env.ARIADA_REQUIRE_BROWSER === '1')
                throw error;
            process.stdout.write(`${JSON.stringify({ acceptance: 'skipped', reason: 'No installed Playwright browser binary' })}\n`);
            return 'skipped';
        }
        throw error;
    }
    finally {
        await rm(projectRoot, { recursive: true, force: true });
    }
}
void runAcceptance().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
});