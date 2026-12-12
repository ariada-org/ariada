// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/src/types.js` and `dist/src/types.d.ts`. The source
// this was built from was never committed; the compiled output is `tsc` with
// the types stripped, so the shapes come back from the declaration file and
// the bodies are the compiled ones.

export type Severity = "critical" | "serious" | "moderate" | "minor" | "unknown";

export interface AriadaFinding {
  id?: string;
  ruleId: string;
  title?: string;
  pageUrl: string;
  selector?: string;
  html?: string;
  severity?: Severity | string;
  wcag?: string[];
  en301549?: string[];
  remediation?: string;
  status?: "open" | "resolved" | "ignored" | string;
}

export interface AriadaReport {
  version?: string;
  scanId?: string;
  generatedAt?: string;
  reportUrl?: string;
  findings: AriadaFinding[];
}

export interface NotionPageProperties {
  Title: {
    title: [{
      text: {
        content: string;
      };
    }];
  };
  Severity: {
    select: {
      name: string;
    };
  };
  "Rule ID": {
    rich_text: [{
      text: {
        content: string;
      };
    }];
  };
  "WCAG SC": {
    rich_text: [{
      text: {
        content: string;
      };
    }];
  };
  Selector: {
    rich_text: [{
      text: {
        content: string;
      };
    }];
  };
  Status: {
    select: {
      name: string;
    };
  };
  Fingerprint: {
    rich_text: [{
      text: {
        content: string;
      };
    }];
  };
  "Report URL": {
    url: string | null;
  };
}

export interface MappedFinding {
  fingerprint: string;
  properties: NotionPageProperties;
}

export interface NotionPageRef {
  id: string;
  url?: string | null;
}

export interface NotionAdapter {
  queryByFingerprint(databaseId: string, fingerprint: string): Promise<NotionPageRef | null>;
  createPage(databaseId: string, properties: NotionPageProperties): Promise<NotionPageRef>;
  updatePage(pageId: string, properties: NotionPageProperties): Promise<NotionPageRef>;
}

export interface SyncResult {
  created: number;
  updated: number;
  pages: NotionPageRef[];
}
