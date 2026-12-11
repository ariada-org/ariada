// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { capture } from '../../src/scanner.js';

// A page whose consent banner loads a tracker only after "Accept", and a page
// that loads the same tracker (and sets a cookie) straight away.
const TRACKER = '/tracker.js';

const GATED = `<!doctype html><html lang="en"><head><title>Gated</title></head><body>
<main><h1>Gated</h1><p>Hello</p></main>
<div id="cookie-banner" role="dialog" aria-label="Cookies"><button id="ok">Accept all</button></div>
<script>
document.getElementById('ok').addEventListener('click', function () {
  document.getElementById('cookie-banner').remove();
  var s = document.createElement('script'); s.src = '${TRACKER}'; document.head.appendChild(s);
});
</script></body></html>`;

const EAGER = `<!doctype html><html lang="en"><head><title>Eager</title>
<script src="${TRACKER}"></script></head><body><main><h1>Eager</h1><p>Hello</p></main></body></html>`;

let server: Server;
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/gated') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(GATED);
    } else if (req.url === '/eager') {
      res.writeHead(200, { 'content-type': 'text/html' }).end(EAGER);
    } else if (req.url === TRACKER) {
      res
        .writeHead(200, { 'content-type': 'text/javascript', 'content-length': '40' })
        .end('document.cookie="_trk=1; path=/"; // pad..');
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise((r) => server.close(r));
});

const trackerRequests = (s: { networkResources: ReadonlyArray<{ url: string }> }): number =>
  s.networkResources.filter((r) => r.url.endsWith(TRACKER)).length;

describe('consent order in the capture', () => {
  it('banner that gates the tracker: nothing tracker-like before consent, DOM is post-consent', async () => {
    const snap = await capture(`${base}/gated`, { allowPrivate: true, screenshot: false });
    expect(trackerRequests(snap)).toBe(0);
    expect(snap.cookies ?? []).toHaveLength(0);
    expect(snap.consent?.uiFound).toBe(true);
    expect(snap.consent?.clicked).toBe(true);
    // the accessibility snapshot is taken after the click: banner gone
    expect(snap.html).not.toContain('id="cookie-banner"');
    // the pre-consent HTML still shows the banner
    expect(snap.preConsentHtml).toContain('id="cookie-banner"');
    // information only: the tracker did load after consent
    expect(snap.consent?.postConsent?.requestCount).toBeGreaterThan(snap.networkResources.length);
  });

  it('page that fires the tracker immediately: tracker and cookie are in the pre-consent data', async () => {
    const snap = await capture(`${base}/eager`, { allowPrivate: true, screenshot: false });
    expect(trackerRequests(snap)).toBe(1);
    expect((snap.cookies ?? []).map((c) => c.name)).toContain('_trk');
    expect(snap.consent?.uiFound).toBe(false);
  });
});
