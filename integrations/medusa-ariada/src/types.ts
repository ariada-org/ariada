// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/types.js` and `dist/src/types.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const PAGE_TYPES = ['pdp', 'plp', 'cart', 'checkout'] as const;

export type PageType = (typeof PAGE_TYPES)[number];

export type Severity = 'minor' | 'moderate' | 'serious' | 'critical' | string;

export interface MedusaAriadaConfig {
    storefrontUrl: string;
    pages: Partial<Record<PageType, string>>;
    outputDir?: string;
    reportFile?: string;
    cliBin?: string;
    severityThreshold?: Severity;
    domains?: string;
}

export interface AriadaFinding {
    id?: string;
    rule?: string;
    message?: string;
    severity?: Severity;
    impact?: Severity;
    pageType?: PageType | string;
    eaaRelevant?: boolean;
    standards?: string[];
    [key: string]: unknown;
}

export interface PageResult {
    pageType: PageType;
    url: string;
    findings: AriadaFinding[];
    status: 'pass' | 'fail';
}

export interface AriadaSummary {
    total: number;
    blocking: number;
    shouldFail: boolean;
    findings: AriadaFinding[];
    pages: PageResult[];
}

export interface ScanResult extends AriadaSummary {
    command: string[];
    exitCode: number;
    reportPath: string;
}
