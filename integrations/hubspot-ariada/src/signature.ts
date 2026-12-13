// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/signature.js` and `dist/signature.d.ts`. The source this
// was built from was never committed; the compiled output is `tsc` with the
// types stripped, so the shapes come back from the declaration file and the
// bodies are the compiled ones.

import { createHmac, timingSafeEqual } from 'node:crypto';

import { HubSpotRequestError } from './errors.js';

export interface HubSpotSignatureInput {
  readonly method: string;
  readonly url: string;
  readonly rawBody: string;
  readonly timestamp: string;
  readonly clientSecret: string;
}

const URI_DECODE_MAP: Record<string, string> = {
  '%3A': ':',
  '%2F': '/',
  '%3F': '?',
  '%40': '@',
  '%21': '!',
  '%24': '$',
  '%27': "'",
  '%28': '(',
  '%29': ')',
  '%2A': '*',
  '%2C': ',',
  '%3B': ';',
};

function decodeSignedUri(url: string): string {
  return url.replace(/%3A|%2F|%3F|%40|%21|%24|%27|%28|%29|%2A|%2C|%3B/giu, (encoded) => URI_DECODE_MAP[encoded.toUpperCase()] ?? encoded);
}

export function createHubSpotSignatureV3(input: HubSpotSignatureInput): string {
  const source = input.method.toUpperCase() +
    decodeSignedUri(input.url) +
    input.rawBody +
    input.timestamp;
  return createHmac('sha256', input.clientSecret).update(source, 'utf8').digest('base64');
}

export function verifyHubSpotSignatureV3(input: HubSpotSignatureInput & {
  readonly signature: string;
  readonly now?: number;
}): void {
  if (input.clientSecret.length < 8) {
    throw new HubSpotRequestError('HUBSPOT_SECRET_UNAVAILABLE', 'HubSpot request validation is not configured', 503);
  }
  if (!/^\d{10,16}$/u.test(input.timestamp)) {
    throw new HubSpotRequestError('HUBSPOT_SIGNATURE_INVALID', 'Invalid HubSpot timestamp', 401);
  }
  const timestamp = Number.parseInt(input.timestamp, 10);
  const now = input.now ?? Date.now();
  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > 5 * 60 * 1000) {
    throw new HubSpotRequestError('HUBSPOT_SIGNATURE_EXPIRED', 'Expired HubSpot signature', 401);
  }
  const expected = createHubSpotSignatureV3(input);
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const actualBuffer = Buffer.from(input.signature, 'utf8');
  if (expectedBuffer.byteLength !== actualBuffer.byteLength ||
    !timingSafeEqual(expectedBuffer, actualBuffer)) {
    throw new HubSpotRequestError('HUBSPOT_SIGNATURE_INVALID', 'Invalid HubSpot signature', 401);
  }
}
