// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { createRequire } from 'node:module';

// The locale list is owned by the installed localization package, not
// restated here: a second copy would drift from it silently, and a drifted
// copy is exactly what the catalogue checks exist to catch. The manifest is
// loaded through createRequire because the package's exports map redirects
// its ./wiki-locales.json subpath to a JS wrapper module, and a bare JSON
// import would need an import attribute under Node's ESM loader.
const require = createRequire(import.meta.url);
const loaded: unknown = require('@agonist/localization/wiki-locales.json');
const localeManifest: unknown =
  loaded !== null && typeof loaded === 'object' && 'default' in loaded
    ? (loaded as { default: unknown }).default
    : loaded;

function localeRows(manifest: unknown): unknown[] {
  if (Array.isArray(manifest)) {
    return manifest;
  }
  if (
    manifest !== null
    && typeof manifest === 'object'
    && Array.isArray((manifest as { locales?: unknown }).locales)
  ) {
    return (manifest as { locales: unknown[] }).locales;
  }
  throw new Error('@agonist/localization 0.1.0 wiki-locales.json must expose a locale array');
}

function localeCode(row: unknown, index: number): string {
  const code =
    typeof row === 'string'
      ? row
      : row !== null && typeof row === 'object' && typeof (row as { code?: unknown }).code === 'string'
        ? (row as { code: string }).code
        : null;

  if (!code || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code)) {
    throw new Error(`Invalid locale at @agonist/localization wiki-locales.json index ${index}`);
  }

  return code;
}

export function parseLocaleCodes(manifest: unknown): string[] {
  const codes = localeRows(manifest).map((row, index) => localeCode(row, index));

  if (codes.length === 0 || new Set(codes).size !== codes.length) {
    throw new Error('@agonist/localization wiki-locales.json must contain unique locale codes');
  }

  return codes;
}

const codes = parseLocaleCodes(localeManifest);

export const PUBLIC_WIKI_LOCALES: readonly string[] = Object.freeze(codes);

export const LOCALIZATION_CONTRACT = Object.freeze({
  package: '@agonist/localization',
  version: '0.1.0',
  localesExport: './wiki-locales.json',
});
