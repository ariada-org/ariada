// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/acceptance.js` and `dist/acceptance.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import { access, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { spawnProcess } from './process.js';
import type { ProcessResult } from './types.js';

const CLI_VERSION = '0.1.0';
const PLAYWRIGHT_VERSION = '1.60.0';
const MISSING_BROWSER = /executable doesn't exist|browserType\.launch|playwright install|browser executable/i;

async function runRequired(command: string, args: string[], cwd: string, label: string, timeoutMs = 180_000): Promise<ProcessResult> {
  const result = await spawnProcess({ command, args, cwd, timeoutMs, env: { NODE_PATH: '' } });
  if (result.exitCode !== 0) {
    throw new Error(`${label} exited ${result.exitCode}: ${result.stderr.trim() || result.stdout.trim() || 'no output'}`);
  }
  return result;
}

async function pack(packagePath: string, destination: string): Promise<string> {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = await runRequired(npm, ['pack', packagePath, '--json', '--ignore-scripts', '--pack-destination', destination], packagePath, `npm pack ${packagePath}`);
  let value: unknown;
  try {
    value = JSON.parse(result.stdout);
  }
  catch (error) {
    throw new Error(`npm pack returned invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const first = Array.isArray(value) ? value[0] : undefined;
  const filename = typeof first === 'object' && first !== null
    ? first['filename']
    : undefined;
  if (typeof filename !== 'string' || filename.length === 0) {
    throw new Error('npm pack did not report a tarball filename');
  }
  return resolve(destination, filename);
}

export async function runAcceptance(): Promise<void> {
  const packageRoot = fileURLToPath(new URL('..', import.meta.url));
  const fixture = fileURLToPath(new URL('../test/fixtures/invalid-app/', import.meta.url));
  const temporaryRoot = await mkdtemp(resolve(tmpdir(), 'cordova-ariada-consumer-'));
  try {
    const artifacts = join(temporaryRoot, 'artifacts');
    const consumerRoot = join(temporaryRoot, 'consumer');
    await mkdir(artifacts, { recursive: true });
    const [integrationTarball, analyzerTarball] = await Promise.all([
      pack(packageRoot, artifacts),
      pack(join(packageRoot, 'vendor/rules-axe'), artifacts),
    ]);
    await cp(fixture, consumerRoot, { recursive: true });
    await writeFile(join(consumerRoot, 'package.json'), `${JSON.stringify({
      name: 'cordova-ariada-acceptance-consumer',
      private: true,
      type: 'module',
      dependencies: {
        '@ariada-integrations/cordova-ariada': `file:${integrationTarball}`,
        '@ariada-org/cli': CLI_VERSION,
        '@ariada-org/rules-axe': `file:${analyzerTarball}`,
        playwright: PLAYWRIGHT_VERSION,
      },
    }, null, 2)}\n`, 'utf8');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    await runRequired(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund'], consumerRoot, 'consumer npm install');
    const integrationEntry = join(consumerRoot, 'node_modules/@ariada-integrations/cordova-ariada/dist/index.js');
    const cliEntry = join(consumerRoot, 'node_modules/@ariada-org/cli/dist/index.js');
    const rulesEntry = join(consumerRoot, 'node_modules/@ariada-org/rules-axe/index.js');
    await Promise.all([access(integrationEntry), access(cliEntry), access(rulesEntry)]);
    const integrationBin = join(dirname(integrationEntry), 'cli.js');
    const scan = await runRequired(process.execPath, [
      integrationBin,
      '--project-root',
      consumerRoot,
      '--mode',
      'report',
      '--severity',
      'minor',
      '--browser',
      'chromium',
    ], consumerRoot, 'installed cordova-ariada scan', 90_000);
    const outputLine = scan.stdout.trim().split('\n').at(-1);
    const summary = JSON.parse(outputLine ?? '');
    if (typeof summary['findingCount'] !== 'number' || summary['findingCount'] < 1) {
      throw new Error('Actual consumer-installed Ariada CLI returned no findings');
    }
    process.stdout.write(`${JSON.stringify({
      acceptance: 'passed',
      boundary: 'isolated consumer install',
      cli: cliEntry,
      analyzer: rulesEntry,
      findingCount: summary['findingCount'],
    })}\n`);
  }
  finally {
    await rm(temporaryRoot, { recursive: true, force: true });
  }
}

async function main(): Promise<number> {
  try {
    await runAcceptance();
    return 0;
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${JSON.stringify({ acceptance: MISSING_BROWSER.test(message) ? 'blocked' : 'failed', message })}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main();
}
