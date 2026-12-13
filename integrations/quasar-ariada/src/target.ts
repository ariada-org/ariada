// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/target.js` and `dist/target.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, resolve, sep } from 'node:path';
import { QuasarAriadaError } from './errors.js';
import type { QuasarMode } from './types.js';

export type ResolvedQuasarTarget = {
    kind: 'url';
    url: string;
} | {
    kind: 'static';
    outputDir: string;
    quasarMode: 'spa' | 'pwa' | 'dist';
} | {
    kind: 'ssr';
    outputDir: string;
    entryPath: string;
    quasarMode: 'ssr';
};
export interface ResolveTargetOptions {
    projectRoot: string;
    url?: string | URL;
    outputDir?: string;
    quasarMode?: QuasarMode;
}
export async function resolveProjectRoot(input: string = process.cwd()): Promise<string> {
    const candidate = resolve(input);
    const canonical = await realpath(candidate).catch(() => undefined);
    if (canonical === undefined || !(await isDirectory(canonical))) {
        throw new QuasarAriadaError('E_TARGET', `Project root is not a readable directory: ${candidate}`);
    }
    return canonical;
}
export async function resolveQuasarTarget(options: ResolveTargetOptions): Promise<ResolvedQuasarTarget> {
    if (options.url !== undefined) {
        if (options.outputDir !== undefined || options.quasarMode !== undefined) {
            throw new QuasarAriadaError('E_TARGET', 'url cannot be combined with outputDir or quasarMode');
        }
        return { kind: 'url', url: normalizeHttpUrl(options.url) };
    }
    const projectRoot = await realpath(options.projectRoot);
    if (options.outputDir !== undefined) {
        const outputDir = await canonicalOutput(projectRoot, resolve(projectRoot, options.outputDir));
        const mode = options.quasarMode ?? inferMode(outputDir);
        return validateOutput(outputDir, mode === 'auto' ? inferMode(outputDir) : mode);
    }
    const mode = options.quasarMode ?? 'auto';
    if (mode !== 'auto') {
        const candidate = mode === 'dist' ? resolve(projectRoot, 'dist') : resolve(projectRoot, 'dist', mode);
        const outputDir = await canonicalOutput(projectRoot, candidate);
        return validateOutput(outputDir, mode);
    }
    const candidates = await Promise.all((['spa', 'pwa', 'ssr'] as const).map(async (candidateMode) => {
        const candidate = resolve(projectRoot, 'dist', candidateMode);
        return (await isDirectory(candidate)) ? { candidate, candidateMode } : undefined;
    }));
    const present = candidates.filter((entry) => entry !== undefined);
    if (present.length > 1) {
        throw new QuasarAriadaError('E_TARGET', `Multiple Quasar outputs exist (${present.map((entry) => entry.candidateMode).join(', ')}); set quasarMode or outputDir`);
    }
    if (present[0] !== undefined) {
        const outputDir = await canonicalOutput(projectRoot, present[0].candidate);
        return validateOutput(outputDir, present[0].candidateMode);
    }
    const dist = resolve(projectRoot, 'dist');
    if (await isFile(resolve(dist, 'index.html'))) {
        return validateOutput(await canonicalOutput(projectRoot, dist), 'dist');
    }
    throw new QuasarAriadaError('E_TARGET', 'No Quasar web output found; build SPA/PWA/SSR, set outputDir, or provide url');
}
export function normalizeHttpUrl(input: string | URL): string {
    let url: URL;
    try {
        url = input instanceof URL ? new URL(input.href) : new URL(input);
    }
    catch (error) {
        throw new QuasarAriadaError('E_TARGET', 'url must be a valid absolute HTTP(S) URL', { cause: error });
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new QuasarAriadaError('E_TARGET', 'url must use http: or https:');
    }
    if (url.username !== '' || url.password !== '') {
        throw new QuasarAriadaError('E_TARGET', 'Credentials are not allowed in url');
    }
    return url.href;
}
export function isPathInside(parent: string, child: string): boolean {
    return child === parent || child.startsWith(`${parent}${sep}`);
}
async function canonicalOutput(projectRoot: string, candidate: string): Promise<string> {
    const canonical = await realpath(candidate).catch(() => undefined);
    if (canonical === undefined || !(await isDirectory(canonical))) {
        throw new QuasarAriadaError('E_TARGET', `Quasar output is not a readable directory: ${candidate}`);
    }
    if (canonical === projectRoot || !isPathInside(projectRoot, canonical)) {
        throw new QuasarAriadaError('E_TARGET', 'Quasar output must be a child directory of projectRoot');
    }
    return canonical;
}
async function validateOutput(outputDir: string, mode: Exclude<QuasarMode, 'auto'>): Promise<ResolvedQuasarTarget> {
    if (mode === 'ssr') {
        const entryPath = resolve(outputDir, 'index.js');
        if (!(await isFile(entryPath))) {
            throw new QuasarAriadaError('E_TARGET', `Quasar SSR entry is missing: ${entryPath}`);
        }
        return { kind: 'ssr', outputDir, entryPath, quasarMode: 'ssr' };
    }
    const indexPath = resolve(outputDir, 'index.html');
    if (!(await isFile(indexPath))) {
        throw new QuasarAriadaError('E_TARGET', `Static Quasar entry is missing: ${indexPath}`);
    }
    return { kind: 'static', outputDir, quasarMode: mode };
}
function inferMode(outputDir: string): 'spa' | 'pwa' | 'ssr' | 'dist' {
    const name = basename(outputDir);
    if (name === 'spa' || name === 'pwa' || name === 'ssr')
        return name;
    if (name === 'client' && basename(dirname(outputDir)) === 'ssr')
        return 'ssr';
    return 'dist';
}
async function isDirectory(path: string): Promise<boolean> {
    return stat(path).then((metadata) => metadata.isDirectory(), () => false);
}
async function isFile(path: string): Promise<boolean> {
    return stat(path).then((metadata) => metadata.isFile(), () => false);
}