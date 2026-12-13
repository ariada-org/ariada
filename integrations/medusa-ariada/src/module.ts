// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/module.js` and `dist/src/module.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { scanStorefront } from './cli-bridge.js';
import type { MedusaAriadaConfig } from './types.js';

export class AriadaMedusaService {
    private readonly config: MedusaAriadaConfig;
    static identifier = 'ariada-medusa';
    constructor(config: MedusaAriadaConfig) {
        this.config = config;
    }
    scan() {
        return scanStorefront(this.config);
    }
}

export const medusaModule = {
    key: AriadaMedusaService.identifier,
    service: AriadaMedusaService,
    boundary: 'storefront-to-admin',
} as const;
