// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // The axe-core smoke run (tests/axe-zero-violations/**) is opt-in via
    // `pnpm test:axe` (vitest.axe.config.ts) so the default suite stays
    // fast and plain-Node/offline.
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/axe-zero-violations/**'],
  },
});
