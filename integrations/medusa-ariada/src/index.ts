// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/index.js` and `dist/src/index.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { medusaAdminWidget } from './admin-widget.js';
import { medusaModule } from './module.js';

export { buildScanCommand, prepareOutputDir, scanStorefront } from './cli-bridge.js';
export { createAdminWidgetModel, medusaAdminWidget } from './admin-widget.js';
export { parseAriadaReport } from './parser.js';
export * from './types.js';
export { medusaModule } from './module.js';

export const medusaPlugin = {
    id: 'ariada-medusa',
    version: '0.1.0',
    module: medusaModule,
    admin: { widgets: [medusaAdminWidget] },
} as const;

export default medusaPlugin;
