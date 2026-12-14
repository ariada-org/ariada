// SPDX-FileCopyrightText: 2025-2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
import {
  runOrchestration,
  type AnalyzerContext,
  type DomainAnalyzer,
  type Finding,
  type ScanOptions,
  type ScanResult,
  type Scanner,
  type UnifiedSnapshot,
} from '@ariada-org/core-engine';
import type { Page } from 'playwright';
import { ulid } from 'ulid';

import { createA11yAnalyzer } from './a11y-analyzer.js';
import { createPlaywrightBoundingBoxResolver } from './bbox-resolver.js';
import { launchBrowser } from './cdp.js';
import {
  acceptConsent,
  applyPreConsent,
  capturePreConsent,
  readCookies,
  settleNetwork,
} from './consent.js';
import { guardedGoto } from './guarded-nav.js';
import { createLogger } from './logger.js';
import { fetchOriginArtifacts } from './origin-artifacts.js';
import { captureSnapshot } from './snapshot.js';

// Consent handling lives in ./consent.js: settle pre-consent, freeze
// cookies/network/HTML, then accept so the DOM snapshot sees the real
// page — the two phases the snapshot's preConsentHtml/consent fields
// exist to keep apart (issue #726 port).

/**
 * Main orchestrator. One browser navigation; UnifiedSnapshot captured once;
 * analyzers fanned out in parallel; cross-domain detector aggregates.
 */
export async function scan(url: string, opts: ScanOptions = {}): Promise<ScanResult> {
  return createScanner(opts).scan(url, opts);
}

/**
 *
 */
export function createScanner(defaults: ScanOptions = {}): Scanner {
  return {
    async scan(url: string, opts: ScanOptions = {}): Promise<ScanResult> {
      const merged: ScanOptions = { ...defaults, ...opts };
      return runScan(url, merged);
    },
  };
}

/**
 * Capture one rich {@link UnifiedSnapshot} for a URL: a single navigation, then
 * the AXTree, DOM outline, rendered HTML, cookies, network resources, perf
 * metrics, and the full rule-library findings run against the live page. No
 * orchestration and no per-element iteration — this is the capture primitive the
 * multi-domain path consumes, so the snapshot rules and the multi-domain engine
 * both see real WCAG findings without running the browser twice.
 */
export async function capture(url: string, opts: ScanOptions = {}): Promise<UnifiedSnapshot> {
  const scanId = ulid();
  const rootLogger = opts.logger ?? createLogger();
  const logger = rootLogger.child({ scanId, url });

  const browserName = opts.playwright?.browser ?? 'chromium';
  const headless = opts.playwright?.headless ?? true;
  const handle = await launchBrowser(browserName, headless);

  try {
    const timeoutMs = opts.timeoutMs ?? 30_000;
    const collected = collectNetworkResources(handle.page);
    const { initialHtml } = await guardedGoto(handle.page, url, {
      timeoutMs,
      ...(opts.allowPrivate === true ? { allowPrivate: true } : {}),
    });
    // Phase 1 — pre-consent: settle, then freeze cookies / network / HTML.
    await settleNetwork(handle.page, timeoutMs);
    const pre = await capturePreConsent(handle.page, collected.resources);
    // Phase 2 — consent: accept so the DOM snapshot sees the real page.
    const consentOutcome = await acceptConsent(handle.page);

    const analyzers = opts.analyzers ?? loadDefaultAnalyzers();
    const runAxe = makeAxeRunner(scanId, url, analyzers, logger);
    const snapshot = await captureSnapshot(handle.page, {
      scanId,
      url,
      ...(opts.screenshot === false ? { screenshot: false } : {}),
      ...(runAxe ? { runAxe } : {}),
    });
    applyPreConsent(
      snapshot,
      pre,
      consentOutcome,
      collected.resources(),
      consentOutcome.clicked ? await readCookies(handle.page) : pre.cookies,
    );
    snapshot.headers = collected.mainHeaders();
    // Ask the origin about its own files. Until now nobody asked: the field
    // was declared, one parser read it, and no path filled it — so a
    // "file missing" finding was reported for every site, including ones
    // that serve the file. The field stays unset only when asking failed,
    // and then the rules stay quiet.
    const artifacts = await fetchOriginArtifacts(handle.page, url, timeoutMs);
    if (artifacts !== undefined) snapshot.originArtifacts = artifacts;
    if (initialHtml) snapshot.initialHtml = initialHtml;
    return snapshot;
  } finally {
    await handle.close();
  }
}

async function runScan(url: string, opts: ScanOptions): Promise<ScanResult> {
  const scanId = ulid();
  const rootLogger = opts.logger ?? createLogger();
  const logger = rootLogger.child({ scanId, url });

  const browserName = opts.playwright?.browser ?? 'chromium';
  const headless = opts.playwright?.headless ?? true;

  const handle = await launchBrowser(browserName, headless);
  const startedAt = Date.now();

  try {
    const timeoutMs = opts.timeoutMs ?? 30_000;

    const collected = collectNetworkResources(handle.page);
    const { initialHtml } = await guardedGoto(handle.page, url, {
      timeoutMs,
      ...(opts.allowPrivate === true ? { allowPrivate: true } : {}),
    });
    // Phase 1 — pre-consent: settle, then freeze cookies / network / HTML.
    await settleNetwork(handle.page, timeoutMs);
    const pre = await capturePreConsent(handle.page, collected.resources);
    // Phase 2 — consent: accept so the DOM snapshot sees the real page.
    const consentOutcome = await acceptConsent(handle.page);

    const analyzers = opts.analyzers ?? loadDefaultAnalyzers();

    // The orchestration path runs the analyzers (axe among them) directly over
    // the live page, so it does not need the capture-time rule-library run.
    const snapshot = await captureSnapshot(handle.page, {
      scanId,
      url,
      ...(opts.screenshot === false ? { screenshot: false } : {}),
    });
    applyPreConsent(
      snapshot,
      pre,
      consentOutcome,
      collected.resources(),
      consentOutcome.clicked ? await readCookies(handle.page) : pre.cookies,
    );
    snapshot.headers = collected.mainHeaders();
    if (initialHtml) snapshot.initialHtml = initialHtml;
    const artifactsOrch = await fetchOriginArtifacts(handle.page, url, timeoutMs);
    if (artifactsOrch !== undefined) snapshot.originArtifacts = artifactsOrch;

    const bboxResolver = createPlaywrightBoundingBoxResolver(handle.page);

    return await runOrchestration({
      scanId,
      url,
      startedAt,
      snapshot,
      analyzers,
      page: handle.page,
      logger,
      bboxResolver,
      ...(opts.emitter !== undefined ? { emitter: opts.emitter } : {}),
      ...(opts.elementIter !== undefined ? { elementIter: opts.elementIter } : {}),
    });
  } finally {
    await handle.close();
  }
}

interface CollectedNetwork {
  resources: () => UnifiedSnapshot['networkResources'];
  /** Response headers of the top-level document (lower-cased keys), for the
   *  security and AI-readiness domains. Empty until the main document responds. */
  mainHeaders: () => Record<string, string>;
}

/**
 * Subscribe to network responses for the lifetime of one navigation and return
 * getters for the collected resource list and the main document's response
 * headers. Subscribed before `goto` so the initial document and its
 * sub-resources are all recorded. Playwright already lower-cases header keys.
 */
function collectNetworkResources(page: Page): CollectedNetwork {
  const resources: UnifiedSnapshot['networkResources'] = [];
  let mainHeaders: Record<string, string> = {};
  page.on('response', (response) => {
    try {
      const headers = response.headers();
      // Keep the headers of the top-level document response (not sub-resources,
      // not iframes). A redirect chain ends on the final document; the last such
      // response wins, matching what the browser ultimately rendered.
      if (
        response.request().resourceType() === 'document' &&
        response.frame() === page.mainFrame()
      ) {
        mainHeaders = headers;
      }
      const lenRaw = headers['content-length'];
      const size = lenRaw ? Number.parseInt(lenRaw, 10) : undefined;
      resources.push({
        url: response.url(),
        status: response.status(),
        ...(headers['content-type'] ? { mimeType: headers['content-type'] } : {}),
        ...(size !== undefined && Number.isFinite(size) ? { size } : {}),
      });
    } catch {
      // A response may already be gone; skip it rather than fail the scan.
    }
  });
  return { resources: () => resources, mainHeaders: () => mainHeaders };
}

/**
 * Build the capture-time hook that runs the full rule library against the live
 * page. It reuses the `a11y` analyzer (axe-core via the rule-library package),
 * which already maps the library output to the `Finding` shape. Returns undefined
 * when no such analyzer is present, so capture simply records no library findings.
 */
function makeAxeRunner(
  scanId: string,
  url: string,
  analyzers: readonly DomainAnalyzer[],
  logger: ScannerLogger,
): ((page: Page) => Promise<Finding[]>) | undefined {
  const a11y = analyzers.find((a) => a.domain === 'a11y');
  if (!a11y) return undefined;
  return async (page: Page): Promise<Finding[]> => {
    const ctx: AnalyzerContext = {
      snapshot: { scanId, url } as unknown as UnifiedSnapshot,
      page,
      logger,
    };
    try {
      return await a11y.analyze(ctx);
    } catch (err) {
      logger.error({ err }, 'capture-time rule library run failed');
      return [];
    }
  };
}

type ScannerLogger = Parameters<typeof runOrchestration>[0]['logger'];

/**
 * The analyzer used when the caller passes none.
 *
 * This was once a dynamic import of `@ariada-org/rules-axe`, reached through a
 * string constant so the compiler would not follow it into a resolution loop.
 * That package is not published, so on the public tree the import resolved to
 * nothing and the scanner refused to scan — while telling the reader to install
 * a package that does not exist. The analyzer lives here now: a scanner whose
 * default cannot be installed alongside it has no default.
 */
function loadDefaultAnalyzers(): DomainAnalyzer[] {
  return [createA11yAnalyzer()];
}
