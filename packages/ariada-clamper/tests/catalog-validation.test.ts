// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

// Ported from the original JavaScript package's suite (test/public-module-
// catalog.test.mjs), which the TypeScript rewrite replaced without these
// validators or their cases (issue #1036). The originals read the real
// registry and catalogue files; those files no longer exist in the tree
// (removed in the July sync), so the fixtures here are generated to the
// same rules — 236 modules, 24 packs — and the mutations are the originals'.
// The one original case not ported is the real-registry content-quality
// sweep (description lengths, duplicate prose): it asserted properties of
// data that no longer exists here, not of the validators.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  CANONICAL_REPOSITORY,
  CATALOG_SCHEMA_URL,
  LOCALIZATION_CONTRACT,
  PUBLIC_WIKI_LOCALES,
  SOURCE_REGISTRY_SCHEMA_URL,
  assertNoSensitiveReferences,
  computeCatalogSnapshotHash,
  parseLocaleCodes,
  validateCatalog,
  validateSourceRegistry,
} from '../src/index.js';

import { assertJsonSchemaValid } from './json-schema-validation.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const require = createRequire(import.meta.url);

function loadLocalizationJson(subpath: string): unknown {
  const loaded: unknown = require(`@agonist/localization/${subpath}`);
  return loaded !== null && typeof loaded === 'object' && 'default' in loaded
    ? (loaded as { default: unknown }).default
    : loaded;
}

const localeManifest = loadLocalizationJson('wiki-locales.json');
const messageManifest = loadLocalizationJson('wiki-messages.json') as Record<string, Record<string, unknown>>;
const packageJson = JSON.parse(readFileSync(join(ROOT, 'packages/ariada-clamper/package.json'), 'utf8')) as {
  dependencies?: Record<string, string>;
};

const canonicalSourceSchemaBytes = readFileSync(join(ROOT, 'packages/ariada-clamper/schema/channel-source-registry-v1.json'), 'utf8');
const canonicalCatalogSchemaBytes = readFileSync(join(ROOT, 'packages/ariada-clamper/schema/public-module-catalog-v1.json'), 'utf8');
const publishedSourceSchemaBytes = readFileSync(join(ROOT, 'apps/ariada-org/public/schemas/channel-source-registry/v1.json'), 'utf8');
const publishedCatalogSchemaBytes = readFileSync(join(ROOT, 'apps/ariada-org/public/schemas/public-module-catalog/v1.json'), 'utf8');
const sourceSchema = JSON.parse(canonicalSourceSchemaBytes) as Record<string, any>;
const catalogSchema = JSON.parse(canonicalCatalogSchemaBytes) as Record<string, any>;

function expectedPack(number: number): number {
  return number <= 6 ? 1 : Math.floor((number - 7) / 10) + 2;
}

function makeRegistry(): Record<string, any> {
  return {
    $schema: SOURCE_REGISTRY_SCHEMA_URL,
    catalogSchema: CATALOG_SCHEMA_URL,
    declaredAt: '2026-01-01T00:00:00.000Z',
    defaultBranch: 'main',
    localization: {
      baseUrl: 'https://wiki.ariada.org/',
      defaultLocale: 'en',
      localesExport: './wiki-locales.json',
      package: '@agonist/localization',
      version: '0.1.0',
    },
    modules: Array.from({ length: 236 }, (_, index) => {
      const number = index + 1;
      return {
        boundary: `Boundary of module S${number}.`,
        deliveryEvidence: null,
        description: `Description of module S${number}.`,
        developmentEvidence: null,
        id: `S${number}`,
        installation: `Install module S${number} from its package page.`,
        name: `Module S${number}`,
        number,
        pack: expectedPack(number),
        productionEvidence: null,
        roles: ['operator', 'reviewer'],
        updatedAt: null,
        useCases: [`Use case for module S${number}.`],
      };
    }),
    repository: CANONICAL_REPOSITORY,
    version: 1,
  };
}

const DELIVERED_INDEX = 6; // S7 — first delivery-shaped channel.
const DELIVERED_COMMIT = 'abcdef0123456789abcdef0123456789abcdef01';
const DELIVERED_TS = '2026-02-01T00:00:00.000Z';

function makeChannel(number: number): Record<string, any> {
  const id = `S${number}`;
  const base: Record<string, any> = {
    ariadaModuleUrl: `https://ariada.org/modules/${id.toLowerCase()}/`,
    boundary: `Boundary of module ${id}.`,
    deliveryEvidenceUrls: [],
    deploymentStatus: 'Not deployed',
    description: `Description of module ${id}.`,
    developmentEvidenceUrl: null,
    developmentStarted: null,
    distributionStatus: 'Not available',
    evidenceCommit: null,
    evidenceUrl: null,
    githubModuleUrl: null,
    id,
    installation: `Not installable: module ${id} is planned.`,
    landed: null,
    name: `Module ${id}`,
    number,
    pack: expectedPack(number),
    productionEvidenceUrl: null,
    publicCodeUrl: null,
    publicationUrl: null,
    published: null,
    roles: ['operator', 'reviewer'],
    state: 'Planned',
    updatedAt: null,
    useCases: [`Use case for module ${id}.`],
    wikiUrl: `https://wiki.ariada.org/en/modules/${id.toLowerCase()}/`,
  };
  if (number - 1 !== DELIVERED_INDEX) return base;
  const codePath = 'packages/example/src/index.ts';
  const landingPath = 'docs/example.md';
  return {
    ...base,
    deliveryEvidenceUrls: [
      `https://github.com/ariada-org/ariada/tree/${DELIVERED_COMMIT}/${codePath}`,
      `https://github.com/ariada-org/ariada/blob/${DELIVERED_COMMIT}/${landingPath}`,
    ],
    distributionStatus: 'Public source',
    evidenceCommit: DELIVERED_COMMIT,
    evidenceUrl: `https://github.com/ariada-org/ariada/tree/${DELIVERED_COMMIT}/${codePath}`,
    githubModuleUrl: `https://github.com/ariada-org/ariada/blob/main/${landingPath}`,
    installation: 'Install the example module from its package page.',
    landed: DELIVERED_TS,
    publicCodeUrl: `https://github.com/ariada-org/ariada/tree/main/${codePath}`,
    state: 'Delivered',
    updatedAt: DELIVERED_TS,
  };
}

function countsFor(channels: readonly Record<string, any>[]): Record<string, number> {
  // Key order is load-bearing: the validator compares counts by
  // JSON.stringify, whose order is insertion order.
  return {
    total: channels.length,
    planned: channels.filter((c) => c.state === 'Planned').length,
    inDevelopment: channels.filter((c) => c.state === 'In development').length,
    delivered: channels.filter((c) => c.state === 'Delivered').length,
    production: channels.filter((c) => c.state === 'Production').length,
  };
}

function makeCatalog(): Record<string, any> {
  const channels = Array.from({ length: 236 }, (_, index) => makeChannel(index + 1));
  const packs = Array.from({ length: 24 }, (_, index) => {
    const members = channels.filter((c) => c.pack === index + 1);
    return {
      counts: countsFor(members),
      id: index + 1,
      moduleCount: members.length,
      moduleIds: members.map((c) => c.id),
    };
  });
  const catalog: Record<string, any> = {
    $schema: CATALOG_SCHEMA_URL,
    channels,
    counts: countsFor(channels),
    generatedAt: DELIVERED_TS,
    packs,
    snapshotHash: '',
    source: {
      branch: 'main',
      catalogSchema: CATALOG_SCHEMA_URL,
      commit: 'b'.repeat(40),
      localesExport: './wiki-locales.json',
      localizationPackage: '@agonist/localization',
      localizationVersion: '0.1.0',
      packCount: 24,
      registry: 'https://raw.githubusercontent.com/ariada-org/ariada/main/config/ariada-channel-source.json',
      registryDeclaredAt: '2026-01-01T00:00:00.000Z',
      registrySchema: SOURCE_REGISTRY_SCHEMA_URL,
      repository: CANONICAL_REPOSITORY,
    },
    version: 1,
    wiki: {
      baseUrl: 'https://wiki.ariada.org/',
      defaultLocale: 'en',
      localeLinks: Object.fromEntries(PUBLIC_WIKI_LOCALES.map((locale) => [locale, `https://wiki.ariada.org/${locale}/modules/`])),
      locales: [...PUBLIC_WIKI_LOCALES],
    },
  };
  catalog.snapshotHash = computeCatalogSnapshotHash(catalog);
  return catalog;
}

const registry = makeRegistry();
const catalog = makeCatalog();

function manifestCodes(value: unknown): string[] {
  const rows = (Array.isArray(value) ? value : (value as { locales: unknown[] }).locales) as unknown[];
  return rows.map((row) => (typeof row === 'string' ? row : (row as { code: string }).code));
}

describe('source registry validator', () => {
  it('is strict, complete, and canonical', () => {
    expect(validateSourceRegistry(registry)).toBe(registry);
    expect(registry.modules).toHaveLength(236);
    expect(new Set(registry.modules.map((m: Record<string, any>) => m.id)).size).toBe(236);
    expect(new Set(registry.modules.map((m: Record<string, any>) => m.pack)).size).toBe(24);
    expect(Array.from({ length: 24 }, (_, i) => registry.modules.filter((m: Record<string, any>) => m.pack === i + 1).length))
      .toEqual([6, ...new Array<number>(23).fill(10)]);
    for (const m of registry.modules as Record<string, any>[]) {
      expect(m.pack).toBe(expectedPack(m.number as number));
    }
    expect(registry.repository).toBe(CANONICAL_REPOSITORY);
  });

  it('rejects non-canonical repository authorities', () => {
    const drifted = structuredClone(registry);
    drifted.repository = ['https://github.com', 'example-org', 'example-repository'].join('/');
    expect(() => validateSourceRegistry(drifted)).toThrow();
  });
});

describe('localization contract', () => {
  it('installed package exposes the exact locale and message contract', () => {
    const packageLocaleCodes = manifestCodes(localeManifest);
    const messageLocaleCodes = Object.keys(messageManifest);
    const messageKeys = Object.keys(messageManifest.en ?? {});

    expect(packageLocaleCodes).toHaveLength(30);
    expect(messageLocaleCodes).toHaveLength(30);
    expect([...PUBLIC_WIKI_LOCALES]).toEqual(packageLocaleCodes);
    expect(messageLocaleCodes).toEqual(packageLocaleCodes);
    for (const locale of messageLocaleCodes) {
      expect(Object.keys(messageManifest[locale] ?? {})).toEqual(messageKeys);
      for (const message of Object.values(messageManifest[locale] ?? {})) {
        expect(typeof message).toBe('string');
      }
    }
    expect(packageJson.dependencies?.['@agonist/localization']).toBe('0.1.0');
    expect(registry.localization.package).toBe('@agonist/localization');
    expect(registry.localization.version).toBe('0.1.0');
    expect(Object.hasOwn(registry.localization, 'locales')).toBe(false);
    expect(LOCALIZATION_CONTRACT).toEqual({
      package: '@agonist/localization',
      version: '0.1.0',
      localesExport: './wiki-locales.json',
    });
  });

  it('malformed localization contracts still fail closed', () => {
    expect(() => parseLocaleCodes({})).toThrow(/must expose a locale array/);
    expect(() => parseLocaleCodes([{ code: 'invalid locale' }])).toThrow(/Invalid locale/);
    expect(() => parseLocaleCodes([{ code: 'en' }, { code: 'en' }])).toThrow(/unique locale codes/);
  });
});

describe('catalog validator', () => {
  it('generated catalog validates', () => {
    expect(validateCatalog(catalog)).toBe(catalog);
    expect(catalog.wiki.locales).toEqual([...PUBLIC_WIKI_LOCALES]);
  });

  it('real-shaped payloads validate against canonical published schemas', () => {
    expect(() => assertJsonSchemaValid(registry, sourceSchema, 'source registry')).not.toThrow();
    expect(() => assertJsonSchemaValid(catalog, catalogSchema, 'catalog')).not.toThrow();
    expect(canonicalSourceSchemaBytes).toBe(publishedSourceSchemaBytes);
    expect(canonicalCatalogSchemaBytes).toBe(publishedCatalogSchemaBytes);
  });

  it('published schemas contain no handwritten locale enumeration', () => {
    const localization = catalogSchema.$defs.localization.properties;
    expect(Object.hasOwn(localization.locales, 'prefixItems')).toBe(false);
    expect(Object.hasOwn(localization.locales, 'maxItems')).toBe(false);
    expect(Object.hasOwn(localization.locales, 'enum')).toBe(false);
    expect(JSON.stringify([sourceSchema, catalogSchema]).includes('"prefixItems"')).toBe(false);
  });

  it('locale drift from the package contract is rejected', () => {
    const drifted = structuredClone(catalog);
    drifted.wiki.locales = (drifted.wiki.locales as unknown[]).slice(1);
    expect(() => validateCatalog(drifted)).toThrow(/locales drifted/);
  });

  it('Delivered requires commit-pinned evidence and origin-main URLs', () => {
    const delivered = catalog.channels[DELIVERED_INDEX] as Record<string, any>;
    expect(delivered.state).toBe('Delivered');

    const mutableEvidence = structuredClone(catalog);
    const target = mutableEvidence.channels[DELIVERED_INDEX] as Record<string, any>;
    target.deliveryEvidenceUrls[0] = (target.deliveryEvidenceUrls[0] as string).replace(`/${target.evidenceCommit}/`, '/main/');
    mutableEvidence.snapshotHash = '0'.repeat(64);
    expect(() => validateCatalog(mutableEvidence)).toThrow(/commit-pinned/);

    const nonMainDelivery = structuredClone(catalog);
    const targetTwo = nonMainDelivery.channels[DELIVERED_INDEX] as Record<string, any>;
    targetTwo.publicCodeUrl = (targetTwo.publicCodeUrl as string).replace('/main/', `/${targetTwo.evidenceCommit}/`);
    nonMainDelivery.snapshotHash = '0'.repeat(64);
    expect(() => validateCatalog(nonMainDelivery)).toThrow(/origin\/main|backed by origin\/main/);
  });

  it('Production claims require strict release evidence', () => {
    const invalid = structuredClone(catalog);
    const target = invalid.channels[DELIVERED_INDEX] as Record<string, any>;
    target.state = 'Production';
    target.distributionStatus = 'Public release';
    target.deploymentStatus = 'Production';
    target.published = target.updatedAt;
    invalid.snapshotHash = '0'.repeat(64);
    expect(() => validateCatalog(invalid)).toThrow(/Production requires release evidence/);
  });

  it('source and catalog schema identifiers are canonical', () => {
    expect(registry.$schema).toBe(SOURCE_REGISTRY_SCHEMA_URL);
    expect(sourceSchema.$id).toBe(SOURCE_REGISTRY_SCHEMA_URL);
    expect(sourceSchema.properties.modules.minItems).toBe(236);
    expect(sourceSchema.properties.modules.maxItems).toBe(236);
    expect(sourceSchema.$defs.module.properties.pack).toEqual({
      type: 'integer',
      minimum: 1,
      maximum: 24,
    });
    expect(Object.hasOwn(sourceSchema.$defs.localization.properties, 'locales')).toBe(false);
    expect(registry.catalogSchema).toBe(CATALOG_SCHEMA_URL);
    expect(catalog.$schema).toBe(CATALOG_SCHEMA_URL);
    expect(catalogSchema.$id).toBe(CATALOG_SCHEMA_URL);
  });
});

describe('sensitive-reference guard', () => {
  it('generic DLP categories reject private authorities and filesystem paths', () => {
    const foreignRepository = ['https://github.com', 'example-org', 'example-repository'].join('/');
    const personalPath = ['', 'home', 'sample-user', 'workspace', 'source.json'].join('/');
    const handoffPath = ['docs', 'internal-project', 'handoff.md'].join('/');

    expect(() => assertNoSensitiveReferences({ value: foreignRepository })).toThrow(/DLP|unsupported|canonical/);
    expect(() => assertNoSensitiveReferences({ value: personalPath })).toThrow(/absolute home path/);
    expect(() => assertNoSensitiveReferences({ value: handoffPath })).toThrow(/private|planning|handoff/);
  });

  it('canonical repository URL boundaries reject lookalikes and path escapes', () => {
    const canonical = CANONICAL_REPOSITORY;
    const accepted = [
      canonical,
      `Repository: ${canonical}\nNext line`,
      `[Canonical repository](${canonical})`,
    ];
    const rejected = [
      'https://github.com.example/ariada-org/ariada',
      `${canonical}-mirror`,
      `${canonical}.git`,
      `${canonical}/segment/../tree/main`,
      `${canonical}%2Fescape`,
      `${canonical}\\escape`,
    ];

    for (const value of accepted) expect(() => assertNoSensitiveReferences({ value })).not.toThrow();
    for (const value of rejected) expect(() => assertNoSensitiveReferences({ value })).toThrow();
  });

  it('public channel matrix asset allowlist is exact', () => {
    const asset = 'https://ariada.org/channel-matrix.json';
    const rejected = [
      `${asset}/neighbor`,
      `${asset}.backup`,
      `${asset}?variant=1`,
      `${asset}#fragment`,
      'https://assets.ariada.org/channel-matrix.json',
      'https://ariada.org.example/channel-matrix.json',
    ];

    expect(() => assertNoSensitiveReferences({ value: asset })).not.toThrow();
    for (const value of rejected) expect(() => assertNoSensitiveReferences({ value })).toThrow();
  });
});
