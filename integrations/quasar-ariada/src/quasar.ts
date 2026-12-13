// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/quasar.js` and `dist/quasar.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { QuasarAriadaError } from './errors.js';
import { runQuasarAriada } from './integration.js';
import type { QuasarAriadaOptions, QuasarAriadaResult } from './types.js';

export interface QuasarAfterBuildParams {
    distDir: string;
}
export type QuasarAfterBuildOptions = Omit<QuasarAriadaOptions, 'url' | 'outputDir'>;
export function createQuasarAriadaAfterBuild(options: QuasarAfterBuildOptions = {}): (params: QuasarAfterBuildParams) => Promise<QuasarAriadaResult> {
    return async (params: QuasarAfterBuildParams) => {
        if (typeof params?.distDir !== 'string' || params.distDir.length === 0) {
            throw new QuasarAriadaError('E_CONFIG', 'Quasar afterBuild params.distDir is required');
        }
        return runQuasarAriada({
            ...options,
            projectRoot: options.projectRoot ?? process.cwd(),
            outputDir: params.distDir,
        });
    };
}