// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ownVersion } from './own-version.js';

/**
 * What produced this report.
 *
 * WHY. The published tool was run over three sites and what it wrote was
 * read: five top-level fields, and not one word about what produced them.
 * No tool version, no rule-set version, no browser.
 *
 * For output that exists as evidence, this is not tidiness. An accessibility
 * statement is something a person signs, and the report under it must say
 * what produced it. Without that, a finding cannot be attributed to a rule
 * set — nor a fixed defect traced through the reports it corrupted: within
 * a single month several rules changed, and no report says which version it
 * was counted against.
 *
 * A VERSION THAT COULD NOT BE LEARNED SAYS SO. It is never omitted: a missing
 * field reads as "there were no rules", which is the opposite of "there were
 * rules, but which ones is unknown". The same order as in neighbouring tools:
 * no findings and unable to look are different answers.
 */
export interface Provenance {
	/** The tool's name, as published. */
	readonly tool: string;
	/** Its version, or `unknown` when it could not be read. */
	readonly version: string;
	/** Versions of the rule and engine packages — one per package, `unknown` on failure. */
	readonly components: Readonly<Record<string, string>>;
	/** When the report was taken. */
	readonly scannedAt: string;
}

/**
 * A report as it lands on disk: provenance ahead of the content.
 *
 * Named in one place, here, so the writing site and the guard speak of one
 * shape rather than agreeing on it by coincidence.
 */
export type WithProvenance<T> = T & { readonly producedBy: Provenance };

/** Packages whose version changes what the report claims. */
const COMPONENT_PACKAGES = [
	'@ariada-org/core-engine',
	'@ariada-org/core-playwright',
	'@ariada-org/wcag-rules-extended',
];

/**
 * A package's inventory record is found by walking the directory tree, not
 * through name resolution.
 *
 * Resolution asks the package what it exposes externally, and all three
 * answer `ERR_PACKAGE_PATH_NOT_EXPORTED` — neither `<name>/package.json` nor
 * even the entry point is open to reading from outside. That is their right;
 * but the version does not stop existing because of it, and it must be asked
 * of the filesystem, not of the export settings.
 */
function packageVersion(name: string): string {
	try {
		let dir = dirname(fileURLToPath(import.meta.url));
		for (let step = 0; step < 8; step += 1) {
			const manifestPath = join(dir, 'node_modules', name, 'package.json');
			if (existsSync(manifestPath)) {
				const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { version?: string };
				return typeof manifest.version === 'string' ? manifest.version : 'unknown';
			}
			const parent = dirname(dir);
			if (parent === dir) break;
			dir = parent;
		}
		return 'unknown';
	}
	catch {
		// `unknown`, not an omission: a missing line reads as "this package was
		// not there", and that claim is stronger and wronger than "the version
		// could not be read".
		return 'unknown';
	}
}

/**
 * @param now where the time comes from — injected so the report is testable
 * @param components which packages to name; injected because in the working
 *   tree all three can be read, and the "version could not be read" case is
 *   otherwise impossible to reproduce. An answer that cannot be invoked
 *   cannot be checked: removing the fallback `unknown` left the guard green
 *   while the list was hard-coded.
 */
export function provenance(
	now: () => Date = () => new Date(),
	components: readonly string[] = COMPONENT_PACKAGES,
): Provenance {
	const versions: Record<string, string> = {};
	for (const name of components) versions[name] = packageVersion(name);
	return {
		tool: '@ariada-org/cli',
		version: ownVersion(),
		components: versions,
		scannedAt: now().toISOString(),
	};
}
