#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was built
// from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { pathToFileURL } from 'node:url';

import { CampaignMonitorAriadaError } from './errors.js';
import { scanCampaignMonitor } from './runner.js';
import type {
  AriadaSeverity,
  CampaignMonitorHostedSurface,
  CampaignMonitorScanOptions,
  CampaignMonitorScanSource,
} from './types.js';

const HOSTED_SURFACES: readonly CampaignMonitorHostedSurface[] = [
  'landing-page',
  'signup-page',
  'campaign-web-view',
];

function usage(): string {
  return [
    'Usage:',
    '  campaignmonitor-ariada url <landing-page|signup-page|campaign-web-view> <https-url> [options]',
    '  campaignmonitor-ariada export <campaign.html> [options]',
    '',
    'Options:',
    '  --output-dir <path>',
    '  --browser <chromium|firefox|webkit>',
    '  --severity-threshold <critical|serious|moderate|minor>',
    '  --timeout-ms <positive integer>',
    '  --help',
    '',
  ].join('\n');
}

function optionValue(args: readonly string[], index: number): string {
  const value = args[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Missing value for option ' + args[index]);
  }
  return value;
}

type BrowserName = Exclude<CampaignMonitorScanOptions['browser'], undefined>;

const BROWSERS: readonly BrowserName[] = ['chromium', 'firefox', 'webkit'];
const SEVERITIES: readonly AriadaSeverity[] = ['critical', 'serious', 'moderate', 'minor'];

function parseBrowser(value: string): BrowserName {
  if (!BROWSERS.includes(value as BrowserName)) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Unsupported browser: ' + value);
  }
  return value as BrowserName;
}

function parseSeverityThreshold(value: string): AriadaSeverity {
  if (!SEVERITIES.includes(value as AriadaSeverity)) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Unsupported severity threshold: ' + value);
  }
  return value as AriadaSeverity;
}

function parseTimeoutMs(value: string): number {
  const timeoutMs = Number(value);
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', '--timeout-ms must be a positive safe integer');
  }
  return timeoutMs;
}

interface OptionValues {
  outputDirectory?: string;
  browser?: BrowserName;
  severityThreshold?: AriadaSeverity;
  timeoutMs?: number;
}

function applyOption(values: OptionValues, name: string | undefined, value: string): void {
  if (name === '--output-dir') {
    values.outputDirectory = value;
  }
  else if (name === '--browser') {
    values.browser = parseBrowser(value);
  }
  else if (name === '--severity-threshold') {
    values.severityThreshold = parseSeverityThreshold(value);
  }
  else if (name === '--timeout-ms') {
    values.timeoutMs = parseTimeoutMs(value);
  }
  else {
    throw new CampaignMonitorAriadaError('INVALID_INPUT', 'Unknown option: ' + String(name));
  }
}

function parseOptions(args: readonly string[]): CampaignMonitorScanOptions {
  const values: OptionValues = {};
  for (let index = 0; index < args.length; index += 2) {
    applyOption(values, args[index], optionValue(args, index));
  }
  return {
    ...(values.outputDirectory === undefined ? {} : { outputDirectory: values.outputDirectory }),
    ...(values.browser === undefined ? {} : { browser: values.browser }),
    ...(values.severityThreshold === undefined ? {} : { severityThreshold: values.severityThreshold }),
    ...(values.timeoutMs === undefined ? {} : { timeoutMs: values.timeoutMs }),
  };
}

function parseSource(args: readonly string[]): {
  readonly source: CampaignMonitorScanSource;
  readonly optionArgs: readonly string[];
} {
  const command = args[0];
  if (command === 'url') {
    const surface = args[1] as CampaignMonitorHostedSurface;
    const url = args[2];
    if (url === undefined ||
      !HOSTED_SURFACES.includes(surface)) {
      throw new CampaignMonitorAriadaError('INVALID_INPUT', usage());
    }
    return {
      source: {
        kind: 'hosted-url',
        surface: surface,
        url,
      },
      optionArgs: args.slice(3),
    };
  }
  if (command === 'export') {
    const path = args[1];
    if (path === undefined) {
      throw new CampaignMonitorAriadaError('INVALID_INPUT', usage());
    }
    return {
      source: { kind: 'exported-html', surface: 'campaign-html-export', path },
      optionArgs: args.slice(2),
    };
  }
  throw new CampaignMonitorAriadaError('INVALID_INPUT', usage());
}

export async function runCli(args: readonly string[]): Promise<number> {
  if (args.includes('--help')) {
    process.stdout.write(usage());
    return 0;
  }
  try {
    const parsed = parseSource(args);
    const result = await scanCampaignMonitor(parsed.source, parseOptions(parsed.optionArgs));
    process.stdout.write(JSON.stringify({
      artifactPath: result.artifactPath,
      exitCode: result.scan.exitCode,
      source: {
        kind: result.source.kind,
        surface: result.source.surface,
      },
      summary: result.scan.summary,
    }, null, 2) + '\n');
    return result.scan.exitCode;
  }
  catch (error) {
    const code = error instanceof CampaignMonitorAriadaError ? error.code : 'UNEXPECTED_ERROR';
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(JSON.stringify({ code, message }) + '\n');
    return code === 'INVALID_INPUT' ? 2 : 3;
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}
