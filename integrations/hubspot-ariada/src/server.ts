// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/server.js` and `dist/server.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { AriadaProcessError, HubSpotRequestError } from './errors.js';
import { createFindingsSummary, renderFindingsSummary } from './renderer.js';
import type { FileReportStore } from './report-store.js';
import { scanPublishedPage, type ScanInvocation, type ScanPublishedPageOptions } from './scanner.js';
import { verifyHubSpotSignatureV3 } from './signature.js';
import { ARIADA_IMPACTS, HUBSPOT_SCAN_RESPONSE_SCHEMA, type AriadaImpact, type HubSpotScanResponse } from './types.js';

export type ScanPage = (url: unknown, options?: ScanPublishedPageOptions) => Promise<ScanInvocation>;

export interface SignedScanRequest {
  readonly method: string;
  readonly url: string;
  readonly rawBody: string;
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
}

export interface ScanServiceOptions {
  readonly clientSecret: string;
  readonly publicOrigin: string;
  readonly reportStore: FileReportStore;
  readonly scanPage?: ScanPage;
  readonly now?: number;
}

export interface HubSpotServerOptions extends ScanServiceOptions {
  readonly scanOptions?: ScanPublishedPageOptions;
}

const MAX_REQUEST_BYTES = 16 * 1024;
const IMPACTS = new Set(ARIADA_IMPACTS);

function headerValue(headers: Readonly<Record<string, string | readonly string[] | undefined>>, wantedName: string): string | undefined {
  const entry = Object.entries(headers).find(([name]) => name.toLowerCase() === wantedName.toLowerCase());
  const value = entry?.[1];
  return typeof value === 'string' ? value : value?.[0];
}

function parseScanBody(rawBody: string): { url: string; severityThreshold?: AriadaImpact; maxFindings?: number } {
  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  }
  catch {
    throw new HubSpotRequestError('REQUEST_JSON_INVALID', 'Request body must be valid JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HubSpotRequestError('REQUEST_BODY_INVALID', 'Request body must be an object');
  }
  const body = value as Record<string, unknown>;
  const allowed = new Set(['url', 'severityThreshold', 'maxFindings']);
  const unknown = Object.keys(body).find((key) => !allowed.has(key));
  if (unknown !== undefined) {
    throw new HubSpotRequestError('REQUEST_BODY_INVALID', `Unknown request field: ${unknown}`);
  }
  if (typeof body['url'] !== 'string') {
    throw new HubSpotRequestError('REQUEST_BODY_INVALID', 'url must be a string');
  }
  const severity = body['severityThreshold'];
  if (severity !== undefined && (typeof severity !== 'string' || !IMPACTS.has(severity as AriadaImpact))) {
    throw new HubSpotRequestError('REQUEST_BODY_INVALID', 'severityThreshold is invalid');
  }
  const maxFindings = body['maxFindings'];
  if (maxFindings !== undefined &&
    (typeof maxFindings !== 'number' ||
      !Number.isSafeInteger(maxFindings) ||
      maxFindings < 1 ||
      maxFindings > 10)) {
    throw new HubSpotRequestError('REQUEST_BODY_INVALID', 'maxFindings must be an integer from 1 through 10');
  }
  return {
    url: body['url'],
    ...(severity === undefined ? {} : { severityThreshold: severity as AriadaImpact }),
    ...(maxFindings === undefined ? {} : { maxFindings }),
  };
}

function normalizePublicOrigin(value: string): string {
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.pathname !== '/' ||
    parsed.search !== '' ||
    parsed.hash !== '') {
    throw new TypeError('publicOrigin must be an HTTPS origin');
  }
  return parsed.origin;
}

export async function handleSignedScanRequest(request: SignedScanRequest, options: ScanServiceOptions, scanOptions: ScanPublishedPageOptions = {}): Promise<HubSpotScanResponse> {
  if (request.method.toUpperCase() !== 'POST') {
    throw new HubSpotRequestError('METHOD_NOT_ALLOWED', 'Only POST is supported', 405);
  }
  const origin = normalizePublicOrigin(options.publicOrigin);
  const requestUrl = new URL(request.url);
  if (requestUrl.origin !== origin || requestUrl.pathname !== '/v1/scan') {
    throw new HubSpotRequestError('REQUEST_URL_INVALID', 'Request URL does not match scan endpoint');
  }
  const signature = headerValue(request.headers, 'x-hubspot-signature-v3');
  const timestamp = headerValue(request.headers, 'x-hubspot-request-timestamp');
  if (signature === undefined || timestamp === undefined) {
    throw new HubSpotRequestError('HUBSPOT_SIGNATURE_MISSING', 'HubSpot signature headers are required', 401);
  }
  verifyHubSpotSignatureV3({
    method: request.method,
    url: request.url,
    rawBody: request.rawBody,
    timestamp,
    signature,
    clientSecret: options.clientSecret,
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  const body = parseScanBody(request.rawBody);
  const invocation = await (options.scanPage ?? scanPublishedPage)(body.url, {
    ...scanOptions,
    ...(body.severityThreshold === undefined
      ? {}
      : { severityThreshold: body.severityThreshold }),
  });
  const reportUrl = await options.reportStore.publish(invocation.rawReport);
  const summaryOptions = {
    reportUrl,
    ...(body.maxFindings === undefined ? {} : { maxFindings: body.maxFindings }),
  };
  const view = createFindingsSummary(invocation.result, summaryOptions);
  return {
    $schema: HUBSPOT_SCAN_RESPONSE_SCHEMA,
    ...view,
    card: renderFindingsSummary(invocation.result, summaryOptions),
  };
}

async function readRequestBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    size += buffer.byteLength;
    if (size > MAX_REQUEST_BYTES) {
      throw new HubSpotRequestError('REQUEST_TOO_LARGE', 'Request body exceeds 16 KiB', 413);
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sendJson(response: ServerResponse, statusCode: number, value: unknown): void {
  const body = `${JSON.stringify(value)}\n`;
  response.writeHead(statusCode, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(body);
}

function requestHeaders(headers: IncomingMessage['headers']): SignedScanRequest['headers'] {
  return headers;
}

function publicError(error: unknown): { status: number; body: { error: { code: string; message: string } } } {
  if (error instanceof HubSpotRequestError) {
    return {
      status: error.statusCode,
      body: { error: { code: error.code, message: error.message } },
    };
  }
  if (error instanceof AriadaProcessError) {
    return {
      status: error.code === 'E_PROCESS_TIMEOUT' ? 504 : 502,
      body: { error: { code: error.code, message: error.message } },
    };
  }
  return {
    status: 500,
    body: { error: { code: 'INTERNAL_ERROR', message: 'Unexpected scan service error' } },
  };
}

export function createHubSpotServer(options: HubSpotServerOptions): Server {
  const origin = normalizePublicOrigin(options.publicOrigin);
  return createServer((request, response) => {
    void (async () => {
      const rawUrl = request.url ?? '/';
      const absoluteUrl = new URL(rawUrl, origin);
      if (absoluteUrl.origin !== origin) {
        throw new HubSpotRequestError('REQUEST_URL_INVALID', 'Request URL has an invalid origin');
      }
      if (request.method === 'GET' && absoluteUrl.pathname === '/healthz') {
        sendJson(response, 200, { status: 'ok', scanner: '@ariada-org/cli@0.1.0' });
        return;
      }
      if (request.method === 'GET' && absoluteUrl.pathname.startsWith('/v1/reports/')) {
        const token = absoluteUrl.pathname.slice('/v1/reports/'.length);
        try {
          const rawReport = await options.reportStore.read(token);
          response.writeHead(200, {
            'Cache-Control': 'private, no-store',
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(rawReport),
            'X-Content-Type-Options': 'nosniff',
          });
          response.end(rawReport);
        }
        catch {
          sendJson(response, 404, {
            error: { code: 'REPORT_NOT_FOUND', message: 'Report was not found' },
          });
        }
        return;
      }
      if (request.method !== 'POST' || absoluteUrl.pathname !== '/v1/scan') {
        throw new HubSpotRequestError('NOT_FOUND', 'Endpoint not found', 404);
      }
      if (!(request.headers['content-type'] as string | undefined)?.toLowerCase().startsWith('application/json')) {
        throw new HubSpotRequestError('CONTENT_TYPE_INVALID', 'Content-Type must be application/json', 415);
      }
      const rawBody = await readRequestBody(request);
      const result = await handleSignedScanRequest({
        method: request.method,
        url: absoluteUrl.toString(),
        rawBody,
        headers: requestHeaders(request.headers),
      }, options, options.scanOptions);
      sendJson(response, 200, result);
    })().catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      const output = publicError(error);
      sendJson(response, output.status, output.body);
    });
  });
}
