// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/acceptance.js` and `dist/acceptance.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { mkdtemp, rm } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { AriadaProcessError } from './errors.js';
import { scanElectronRenderer } from './integration.js';

const CHROMIUM_ABSENT = /Executable doesn't exist|browserType\.launch|playwright install|chromium.+(?:not found|missing)|failed to launch/i;

export async function runAcceptance(): Promise<void> {
  const packageRoot = fileURLToPath(new URL('..', import.meta.url));
  const temporaryRoot = await mkdtemp(resolve(packageRoot, '.electron-ariada-acceptance-'));
  try {
    const result = await scanElectronRenderer({
      projectRoot: packageRoot,
      rendererPath: 'test/fixtures/invalid-renderer',
      outputDir: relative(packageRoot, resolve(temporaryRoot, 'output')),
      mode: 'report',
      browser: 'chromium',
      timeoutMs: 30_000,
    });
    if (result.findingCount < 1) {
      throw new Error('Actual Ariada CLI acceptance scan returned fewer than one finding');
    }
    process.stdout.write(`${JSON.stringify({
      acceptance: 'passed',
      cli: '@ariada-org/cli',
      browser: 'chromium',
      cliExitCode: result.cliExitCode,
      findingCount: result.findingCount,
      severityCounts: result.severityCounts,
    })}\n`);
  }
  finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

async function acceptanceMain(): Promise<number> {
  try {
    await runAcceptance();
    return 0;
  }
  catch (error) {
    const processText = error instanceof AriadaProcessError
      ? `${error.message}\n${error.processResult?.stderr ?? ''}`
      : '';
    if (CHROMIUM_ABSENT.test(processText)) {
      process.stderr.write(`${JSON.stringify({
        acceptance: 'blocked',
        blocker: 'CHROMIUM_RUNTIME_ABSENT',
        browser: 'chromium',
        message: 'The actual CLI acceptance scan was attempted, but no compatible existing Playwright Chromium runtime was available. No browser was downloaded.',
      })}\n`);
      return 2;
    }
    process.stderr.write(`${JSON.stringify({
      acceptance: 'failed',
      message: error instanceof Error ? error.message : String(error),
    })}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await acceptanceMain();
}
