// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

export {
    LOCALIZATION_CONTRACT,
    parseLocaleCodes,
} from './localization-contract.js';
export {
    CANONICAL_REPOSITORY,
    CATALOG_SCHEMA_URL,
    SOURCE_REGISTRY_SCHEMA_URL,
    assertNoSensitiveReferences,
    computeCatalogSnapshotHash,
    validateCatalog,
    validateSourceRegistry,
} from './profiles/catalog-validation.js';
export {
    PUBLIC_MODULE_CATALOG_PROFILE,
    PUBLIC_MODULE_CATALOG_SCHEMA_URL,
    PUBLIC_WIKI_LOCALES,
    assertClamperProfile,
    assertClamperPublicText,
    assertClamperRobots,
    createPublicModuleCatalogSnapshotId,
    evaluateClamperProfile,
    evaluateClamperPublicText,
    evaluateClamperRobots,
    type ClamperDecision,
    type ClamperFinding,
    type PublicModuleCatalog,
    type PublicModuleCatalogChannel,
    type PublicModuleCatalogState,
} from './profiles/public-module-catalog.js';
