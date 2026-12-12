// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/acceptance.js` and `dist/acceptance.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { scanExpoWeb } from './scan';

function assertPackageLocalAnalyzer(packageRoot: string): void {
    const expectedManifest = join(packageRoot, 'node_modules', '@ariada-org', 'rules-axe', 'package.json');
    const requireFromCorePlaywright = createRequire(join(packageRoot, 'node_modules', '@ariada-org', 'core-playwright', 'dist', 'scanner.js'));
    const resolvedManifest = (requireFromCorePlaywright.resolve.paths('@ariada-org/rules-axe') ?? [])
        .map((searchPath) => join(searchPath, '@ariada-org', 'rules-axe', 'package.json'))
        .find((candidate) => existsSync(candidate));
    if (resolvedManifest !== expectedManifest) {
        throw new Error(`Expected package-local @ariada-org/rules-axe at ${expectedManifest}; resolved ${resolvedManifest ?? 'nothing'}`);
    }
}

async function main(): Promise<void> {
    const packageRoot = resolve(__dirname, '..');
    assertPackageLocalAnalyzer(packageRoot);
    const outputDir = await mkdtemp(join(tmpdir(), 'expo-ariada-acceptance-'));
    try {
        const result = await scanExpoWeb({
            projectRoot: packageRoot,
            exportDir: 'test/fixtures/expo-web-export',
            outputDir,
            severityThreshold: 'minor',
            browser: 'chromium',
            timeoutMs: 30_000,
        });
        if (result.envelope.findings.length < 1 || result.envelope.exitCode !== 1) {
            throw new Error('Expected the intentionally-invalid Expo web fixture to produce a finding');
        }
        console.log(`PASS actual @ariada-org/cli boundary: ${result.envelope.findings.length} finding(s), first rule ${result.envelope.findings[0]?.ruleId ?? 'unknown'}`);
    }
    finally {
        await rm(outputDir, { recursive: true, force: true });
    }
}

void main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    if (/executable doesn't exist|browser.*(missing|not found)|playwright install/i.test(message)) {
        console.error(`EXTERNAL_BROWSER_BLOCKER: ${message}`);
    }
    else {
        console.error(`ACCEPTANCE_FAILED: ${message}`);
    }
    process.exitCode = 1;
});
