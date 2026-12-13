// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/report-store.js` and `dist/report-store.d.ts`. The
// source this was built from was never committed; the compiled output is `tsc`
// with the types stripped, so the shapes come back from the declaration file
// and the bodies are the compiled ones.
//
// It is no longer held by the comparison with that output; its guarantee is
// behavioural — tests of what it does, not of how it reads.

import { randomBytes } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import { mkdir, open, writeFile, type FileHandle } from 'node:fs/promises';
import { resolve } from 'node:path';

export interface FileReportStoreOptions {
  readonly directory: string;
  readonly publicOrigin: string;
  readonly tokenFactory?: () => string;
}

const REPORT_TOKEN = /^[A-Za-z0-9_-]{32}$/u;
const MAX_REPORT_BYTES = 1024 * 1024;

function normalizeOrigin(value: string): string {
  const origin = new URL(value);
  if (origin.protocol !== 'https:' ||
    origin.username !== '' ||
    origin.password !== '' ||
    origin.pathname !== '/' ||
    origin.search !== '' ||
    origin.hash !== '') {
    throw new TypeError('publicOrigin must be an HTTPS origin');
  }
  return origin.origin;
}

export class FileReportStore {
  readonly #directory: string;
  readonly #origin: string;
  readonly #tokenFactory: () => string;

  constructor(options: FileReportStoreOptions) {
    if (options.directory.trim().length === 0) {
      throw new TypeError('report directory must not be empty');
    }
    this.#directory = resolve(options.directory);
    this.#origin = normalizeOrigin(options.publicOrigin);
    this.#tokenFactory =
      options.tokenFactory ?? (() => randomBytes(24).toString('base64url'));
  }

  async publish(rawReport: string): Promise<string> {
    const bytes = Buffer.byteLength(rawReport, 'utf8');
    if (bytes < 2 || bytes > MAX_REPORT_BYTES) {
      throw new TypeError(`report must be between 2 and ${MAX_REPORT_BYTES} bytes`);
    }
    await mkdir(this.#directory, { recursive: true, mode: 0o700 });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const token = this.#tokenFactory();
      if (!REPORT_TOKEN.test(token)) {
        throw new TypeError('report token factory must return 32 URL-safe characters');
      }
      try {
        await writeFile(this.#path(token), rawReport, {
          encoding: 'utf8',
          flag: 'wx',
          mode: 0o600,
        });
        return `${this.#origin}/v1/reports/${token}`;
      }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
          throw error;
      }
    }
    throw new Error('unable to allocate a unique report token');
  }

  async read(token: string): Promise<string> {
    if (!REPORT_TOKEN.test(token)) {
      throw new TypeError('invalid report token');
    }
    const path = this.#path(token);
    // One open, and both questions asked of the handle. Asking the path twice
    // — once with `lstat` for its kind and size, once with `readFile` for its
    // bytes — leaves a gap in which the name can come to mean a different
    // file, and the size bound then vouches for contents it never saw.
    // (Recorded divergence from dist/, whose recovered form asked twice; see
    // the release registry.)
    let handle: FileHandle;
    try {
      handle = await open(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ELOOP') {
        throw new TypeError('stored report is not a valid regular report file');
      }
      throw error;
    }
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size < 2 || info.size > MAX_REPORT_BYTES) {
        throw new TypeError('stored report is not a valid regular report file');
      }
      return await handle.readFile('utf8');
    }
    finally {
      await handle.close();
    }
  }

  #path(token: string): string {
    return resolve(this.#directory, `${token}.json`);
  }
}
