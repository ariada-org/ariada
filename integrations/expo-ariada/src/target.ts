// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/target.js` and `dist/target.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

import type { NormalizedExpoAriadaConfig } from './config';

export type ResolvedScanTarget = {
    readonly kind: 'url';
    readonly url: string;
} | {
    readonly kind: 'export';
    readonly directory: string;
};

async function isFile(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isFile();
    }
    catch (error) {
        if (typeof error === 'object' &&
            error !== null &&
            'code' in error &&
            error.code === 'ENOENT') {
            return false;
        }
        throw error;
    }
}

export async function resolveScanTarget(config: NormalizedExpoAriadaConfig, projectRoot: string): Promise<ResolvedScanTarget> {
    if (config.source.kind === 'url') {
        return { kind: 'url', url: config.source.url };
    }
    const requestedDirectory = isAbsolute(config.source.exportDir)
        ? resolve(config.source.exportDir)
        : resolve(projectRoot, config.source.exportDir);
    const directIndex = join(requestedDirectory, 'index.html');
    if (await isFile(directIndex)) {
        return { kind: 'export', directory: requestedDirectory };
    }
    // Expo's server output places browser assets in dist/client.
    const clientDirectory = join(requestedDirectory, 'client');
    const clientIndex = join(clientDirectory, 'index.html');
    if (await isFile(clientIndex)) {
        return { kind: 'export', directory: clientDirectory };
    }
    throw new Error([
        'Expo web export not found.',
        `Expected ${directIndex} or ${clientIndex}.`,
        'Run: npx expo export --platform web --output-dir <directory>',
    ].join(' '));
}
