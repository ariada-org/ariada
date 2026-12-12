// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/source.js` and `dist/src/source.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

import type { AriadaFinding, AriadaReport } from "./types.js";

interface ReportShape {
  findings?: unknown;
  violations?: unknown;
  version?: unknown;
  scanId?: unknown;
  generatedAt?: unknown;
  reportUrl?: unknown;
}

interface FindingShape {
  id?: unknown;
  ruleId?: unknown;
  title?: unknown;
  pageUrl?: unknown;
  selector?: unknown;
  html?: unknown;
  severity?: unknown;
  wcag?: unknown;
  en301549?: unknown;
  remediation?: unknown;
  status?: unknown;
}

export function parseAriadaReport(input: unknown): AriadaReport {
  if (!input || typeof input !== "object")
    throw new Error("Ariada report must be an object");
  const value = input as ReportShape;
  const raw = value.findings ?? value.violations;
  if (!Array.isArray(raw))
    throw new Error("Ariada report must contain findings[]");
  const findings = raw.map((item, index) => normalizeFinding(item, index));
  return {
    version: typeof value.version === "string" ? value.version : undefined,
    scanId: typeof value.scanId === "string" ? value.scanId : undefined,
    generatedAt: typeof value.generatedAt === "string" ? value.generatedAt : undefined,
    reportUrl: typeof value.reportUrl === "string" ? value.reportUrl : undefined,
    findings
  };
}

function normalizeFinding(value: unknown, index: number): AriadaFinding {
  if (!value || typeof value !== "object")
    throw new Error(`Finding ${index} must be an object`);
  const item = value as FindingShape;
  if (typeof item.ruleId !== "string" || typeof item.pageUrl !== "string") {
    throw new Error(`Finding ${index} requires ruleId and pageUrl`);
  }
  return {
    id: typeof item.id === "string" ? item.id : undefined,
    ruleId: item.ruleId,
    title: typeof item.title === "string" ? item.title : undefined,
    pageUrl: item.pageUrl,
    selector: typeof item.selector === "string" ? item.selector : undefined,
    html: typeof item.html === "string" ? item.html : undefined,
    severity: typeof item.severity === "string" ? item.severity : "unknown",
    wcag: Array.isArray(item.wcag) ? item.wcag.filter((v) => typeof v === "string") : [],
    en301549: Array.isArray(item.en301549) ? item.en301549.filter((v) => typeof v === "string") : [],
    remediation: typeof item.remediation === "string" ? item.remediation : undefined,
    status: typeof item.status === "string" ? item.status : "open"
  };
}
