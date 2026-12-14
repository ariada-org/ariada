// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
// Axe smoke vitest configuration — runs only tests/axe-zero-violations/**.
//
// The default vitest.config.ts excludes that directory so the plain
// `pnpm test` suite stays fast and plain-Node/offline; the axe-core +
// happy-dom run is opt-in via `pnpm test:axe`.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/axe-zero-violations/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    testTimeout: 60_000,
  },
});
