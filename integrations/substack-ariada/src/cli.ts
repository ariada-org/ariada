// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/cli.js` and `dist/cli.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.
// This module is released from that comparison; its guarantee now lives in
// the behavioural tests named for it in the release registry.

import { CliScanArtifactError } from './artifact.js';
import type { AriadaBrowser, AriadaSeverity } from './contracts.js';
import { AriadaInvocationError, scanSubstackUrl, SubstackUrlError } from './scanner.js';

export const PACKAGE_VERSION = '0.1.0';
const HELP = `Usage: substack-ariada [options] <url>

Scan a public Substack publication, post, or archive URL with Ariada.

Options:
  --output-dir <path>           Artifact directory (default: ariada-substack-output)
  --browser <name>              chromium | firefox | webkit (default: chromium)
  --severity-threshold <level>  minor | moderate | serious | critical (default: moderate)
  --timeout-ms <ms>             Navigation timeout, 1..300000 (default: 30000)
  --allow-custom-domain         Permit an explicitly supplied custom Substack domain
  -h, --help                    Show help
  -V, --version                 Show version
`;
class CliArgumentError extends Error {
    override readonly name = 'CliArgumentError';
}
interface CliOptions {
    outputDirectory?: string;
    browser?: AriadaBrowser;
    severityThreshold?: AriadaSeverity;
    timeoutMs?: number;
    allowCustomDomain?: boolean;
}
interface ParsedArguments {
    action: 'help' | 'version' | 'scan';
    url?: string;
    options: CliOptions;
}
function requireValue(argv: readonly string[], index: number, flag: string): string {
    const value = argv[index + 1];
    if (value === undefined || value.length === 0) {
        throw new CliArgumentError(`${flag} requires a value.`);
    }
    return value;
}
function earlyActionFor(argument: string): ParsedArguments | undefined {
    if (argument === '-h' || argument === '--help') {
        return { action: 'help', options: {} };
    }
    if (argument === '-V' || argument === '--version') {
        return { action: 'version', options: {} };
    }
    return undefined;
}
function readValuedOption(argument: string, argv: readonly string[], index: number, options: CliOptions): boolean {
    if (argument === '--output-dir') {
        options.outputDirectory = requireValue(argv, index, argument);
        return true;
    }
    if (argument === '--browser') {
        options.browser = requireValue(argv, index, argument) as AriadaBrowser;
        return true;
    }
    if (argument === '--severity-threshold') {
        options.severityThreshold = requireValue(argv, index, argument) as AriadaSeverity;
        return true;
    }
    if (argument === '--timeout-ms') {
        const raw = requireValue(argv, index, argument);
        options.timeoutMs = Number(raw);
        return true;
    }
    return false;
}
function addPositional(argument: string, positional: string[]): void {
    if (argument.startsWith('-')) {
        throw new CliArgumentError(`Unknown option: ${argument}`);
    }
    positional.push(argument);
}
function parseArguments(argv: readonly string[]): ParsedArguments {
    const options: CliOptions = {};
    const positional: string[] = [];
    let optionsEnded = false;
    for (let index = 0; index < argv.length; index += 1) {
        const argument = argv[index];
        if (argument === undefined)
            continue;
        if (optionsEnded) {
            positional.push(argument);
            continue;
        }
        if (argument === '--') {
            optionsEnded = true;
            continue;
        }
        const early = earlyActionFor(argument);
        if (early !== undefined) {
            return early;
        }
        if (argument === '--allow-custom-domain') {
            options.allowCustomDomain = true;
            continue;
        }
        if (readValuedOption(argument, argv, index, options)) {
            index += 1;
            continue;
        }
        addPositional(argument, positional);
    }
    if (positional.length !== 1) {
        throw new CliArgumentError('Exactly one URL is required.');
    }
    return { action: 'scan', url: positional[0], options };
}
export async function main(argv: readonly string[], stdout: NodeJS.WritableStream = process.stdout, stderr: NodeJS.WritableStream = process.stderr): Promise<number> {
    let parsed: ParsedArguments;
    try {
        parsed = parseArguments(argv);
    }
    catch (error) {
        stderr.write(`substack-ariada: ${error instanceof Error ? error.message : String(error)}\n`);
        return 2;
    }
    if (parsed.action === 'help') {
        stdout.write(HELP);
        return 0;
    }
    if (parsed.action === 'version') {
        stdout.write(`${PACKAGE_VERSION}\n`);
        return 0;
    }
    try {
        const result = await scanSubstackUrl(parsed.url ?? '', parsed.options);
        const counts = result.artifact.summary.byImpact;
        stdout.write(`Substack ${result.target.kind} scan ${result.artifact.exitCode === 0 ? 'passed' : 'found violations'}: ${result.artifact.summary.total} finding(s) ` +
            `(${counts.critical} critical, ${counts.serious} serious, ` +
            `${counts.moderate} moderate, ${counts.minor} minor).\n` +
            `Artifact: ${result.artifactPath}\n`);
        return result.artifact.exitCode;
    }
    catch (error) {
        const expected = error instanceof CliArgumentError ||
            error instanceof SubstackUrlError;
        const runtime = error instanceof AriadaInvocationError ||
            error instanceof CliScanArtifactError;
        stderr.write(`substack-ariada: ${error instanceof Error ? error.message : String(error)}\n`);
        return expected ? 2 : runtime ? 3 : 3;
    }
}
