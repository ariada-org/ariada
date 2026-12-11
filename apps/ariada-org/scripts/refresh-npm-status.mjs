#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Alexander Brichkin (Agonist Development AB)
// SPDX-License-Identifier: EUPL-1.2
//
// Refreshes src/registry/npm-status.json: for every public package in the monorepo
// (packages/*/package.json, not private) it asks the npm registry which version
// is published. The site build reads this file; CI never needs the network.
//
//   pnpm --filter ariada-org refresh:npm      # then commit the JSON
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const packagesDir = resolve(here, "../../../packages");
const outFile = resolve(here, "../src/registry/npm-status.json");

const names = [];
for (const d of readdirSync(packagesDir, { withFileTypes: true })) {
  if (!d.isDirectory()) continue;
  try {
    const pkg = JSON.parse(readFileSync(join(packagesDir, d.name, "package.json"), "utf-8"));
    if (pkg.private !== true && typeof pkg.name === "string") names.push(pkg.name);
  } catch {
    /* no package.json */
  }
}
names.sort((a, b) => a.localeCompare(b));

async function lookup(name) {
  const url = "https://registry.npmjs.org/" + name.replace("/", "%2F");
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { accept: "application/vnd.npm.install-v1+json" } });
    if (res.status === 404) return null;
    if (res.ok) {
      const body = await res.json();
      return body["dist-tags"]?.latest ?? null;
    }
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
  throw new Error(`npm registry lookup failed for ${name}`);
}

const packages = {};
for (let i = 0; i < names.length; i += 8) {
  const batch = names.slice(i, i + 8);
  const versions = await Promise.all(batch.map(lookup));
  batch.forEach((n, j) => {
    packages[n] = versions[j];
  });
}

const out = { generatedAt: new Date().toISOString().slice(0, 10), source: "https://registry.npmjs.org", packages };
writeFileSync(outFile, JSON.stringify(out, null, 2) + "\n");
const published = Object.values(packages).filter(Boolean).length;
console.log(`npm-status.json: ${published} of ${names.length} public packages published`);
