// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/plugin.js` and `dist/plugin.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import type { ConfigPlugin } from '@expo/config-plugins';

import { normalizeExpoAriadaConfig, type ExpoAriadaConfig } from './config';

/**
 * Expo config plugin shape documented at:
 * https://docs.expo.dev/config-plugins/plugins/
 *
 * This plugin intentionally adds no native mods. It records validated web scan
 * metadata for tooling and leaves iOS and Android projects untouched.
 */
const withExpoAriada: ConfigPlugin<ExpoAriadaConfig | undefined> = (config, options) => {
    const normalized = normalizeExpoAriadaConfig(options ?? {});
    config.extra = {
        ...config.extra,
        expoAriada: normalized,
    };
    return config;
};

export default withExpoAriada;
