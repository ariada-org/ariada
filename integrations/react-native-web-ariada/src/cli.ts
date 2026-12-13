#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { ConfigurationError, mergeOptions, parseCommandLine, readConfigFile } from './config.js';
import { AriadaIntegrationError, runReactNativeWebScan } from './integration.js';
import { INTEGRATION_VERSION } from './types.js';

const HELP = `react-native-web-ariada [scan] [options]

Thin web-DOM integration over @ariada-org/cli.

Options:
  --config <path>                 JSON configuration file
  --url <http(s)-url>             Already-served React Native Web URL
  --build-output <directory>      Built web output containing index.html
  --output-dir <directory>        Report directory
  --mode <gate|report>            Gate findings or report without blocking
  --browser <name>                chromium, firefox, or webkit
  --severity-threshold <level>    critical, serious, moderate, or minor
  --timeout-ms <milliseconds>     Ariada navigation timeout (1..600000)
  -h, --help                      Show help
  -v, --version                   Show integration version
`;

async function main(): Promise<void> {
  try {
    const parsed = parseCommandLine(process.argv.slice(2));
    if (parsed.help) {
      process.stdout.write(HELP);
      return;
    }
    if (parsed.version) {
      process.stdout.write(`${INTEGRATION_VERSION}\n`);
      return;
    }
    const fileOptions =
      parsed.configPath === undefined ? {} : await readConfigFile(parsed.configPath);
    const result = await runReactNativeWebScan(mergeOptions(fileOptions, parsed.overrides));
    process.stdout.write(`${JSON.stringify(result)}\n`);
    process.exitCode = result.decision.exitCode;
  } catch (error) {
    const exitCode =
      error instanceof ConfigurationError || error instanceof AriadaIntegrationError
        ? error.exitCode
        : 3;
    process.stderr.write(
      `${JSON.stringify({
        level: 'error',
        code: error instanceof ConfigurationError ? 'E_CONFIG' : 'E_INTEGRATION',
        message: error instanceof Error ? error.message : String(error),
      })}\n`,
    );
    process.exitCode = exitCode;
  }
}

await main();
