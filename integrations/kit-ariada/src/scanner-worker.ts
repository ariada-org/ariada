// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/scanner-worker.js` and `dist/scanner-worker.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.

interface ScannerModule {
    readonly runScan?: unknown;
}

type RunScan = (url: string, options: {
    readonly outputDir: string;
    readonly browser: string;
    readonly format: string;
    readonly severityThreshold: string;
    readonly timeoutMs: number;
}, stdout: NodeJS.WritableStream, stderr: NodeJS.WritableStream) => Promise<number>;

const SCANNER_SUBPATH = '@ariada-org/cli/scanner';
const CLI_ROOT = '@ariada-org/cli';

function scanner(module: ScannerModule, entrypoint: string): RunScan {
    if (typeof module.runScan !== 'function')
        throw new TypeError(`${entrypoint} does not export runScan.`);
    return module.runScan as RunScan;
}

function missingSubpath(error: unknown): boolean {
    if (typeof error !== 'object' || error === null || !('code' in error))
        return false;
    const code = String(error.code);
    return code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' || code === 'ERR_MODULE_NOT_FOUND';
}

async function loadScanner(): Promise<RunScan> {
    try {
        return scanner((await import(SCANNER_SUBPATH)), SCANNER_SUBPATH);
    }
    catch (error) {
        if (!missingSubpath(error))
            throw error;
        return scanner((await import(CLI_ROOT)), CLI_ROOT);
    }
}

interface ScannerArgs {
    readonly url: string;
    readonly outputDir: string;
    readonly browser: string;
    readonly severityThreshold: string;
    readonly timeoutMs: number;
}

function readArgs(argv: string[]): ScannerArgs {
    const [url, ...flags] = argv;
    if (url === undefined)
        throw new TypeError('Missing scanner URL.');
    const values = new Map<string, string>();
    for (let index = 0; index < flags.length; index += 2) {
        const flag = flags[index];
        const value = flags[index + 1];
        if (flag === undefined || value === undefined || !flag.startsWith('--')) {
            throw new TypeError('Scanner worker flags must be --name value pairs.');
        }
        if (values.has(flag))
            throw new TypeError(`Duplicate scanner worker flag: ${flag}`);
        values.set(flag, value);
    }
    const allowed = new Set(['--output-dir', '--browser', '--severity-threshold', '--timeout-ms']);
    for (const flag of values.keys())
        if (!allowed.has(flag))
            throw new TypeError(`Unknown scanner worker flag: ${flag}`);
    const outputDir = values.get('--output-dir');
    const browser = values.get('--browser');
    const severityThreshold = values.get('--severity-threshold');
    const timeoutText = values.get('--timeout-ms');
    if (outputDir === undefined || browser === undefined || severityThreshold === undefined || timeoutText === undefined) {
        throw new TypeError('Scanner worker is missing required options.');
    }
    if (browser !== 'chromium' && browser !== 'firefox' && browser !== 'webkit')
        throw new TypeError('Invalid browser.');
    if (!['minor', 'moderate', 'serious', 'critical'].includes(severityThreshold)) {
        throw new TypeError('Invalid severity threshold.');
    }
    const timeoutMs = Number(timeoutText);
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 300_000)
        throw new TypeError('Invalid timeout.');
    return {
        url,
        outputDir,
        browser,
        severityThreshold: severityThreshold,
        timeoutMs,
    };
}

try {
    const args = readArgs(process.argv.slice(2));
    const runScan = await loadScanner();
    const code = await runScan(args.url, {
        outputDir: args.outputDir,
        browser: args.browser,
        format: 'json',
        severityThreshold: args.severityThreshold,
        timeoutMs: args.timeoutMs,
    }, process.stdout, process.stderr);
    if (!Number.isInteger(code) || code < 0 || code > 5)
        throw new TypeError(`Scanner returned invalid exit code ${String(code)}.`);
    process.exitCode = code;
}
catch (error) {
    process.stderr.write(`${JSON.stringify({
        level: 'error',
        code: 'E_KIT_SCANNER_BOUNDARY',
        message: error instanceof Error ? error.message : String(error),
    })}\n`);
    process.exitCode = 3;
}

export {};
