<!-- SPDX-FileCopyrightText: 2026 Agonist Development AB -->
<!-- SPDX-License-Identifier: EUPL-1.2 -->

# Chrome Web Store — Privacy practices tab

Copy each block into the matching field. Every statement below was checked
against the code on 2026-12-05; nothing here is aspirational.

---

## Single purpose description

> Ariada checks the page you are looking at against published accessibility and
> compliance requirements — WCAG 2.2, EN 301 549 and the European Accessibility
> Act — and shows what fails, where it is on the page, and which requirement it
> breaks. Everything runs inside the browser: the page is read in place and no
> part of it is sent anywhere.

---

## Permission justifications

### `activeTab`

> The extension examines the page the user is looking at, and only when the user
> asks. Opening the side panel and pressing Scan is the action that grants
> access to that one tab; nothing runs on any other tab, and the extension has
> no standing access to browsing history or to tabs the user has not acted on.
> This is the narrowest permission that allows a scan of the current page, which
> is the extension's only function.

### `scripting`

> The check has to run inside the page, because what matters is the rendered
> result — the accessibility tree the browser builds, computed styles, the
> contrast a reader actually sees. None of that is visible from outside the
> page. `chrome.scripting.executeScript` injects the analysis into the tab the
> user chose to scan, at the moment they press Scan, and it is removed when the
> tab is closed. There is no static content script and no injection into tabs
> the user has not acted on.

### `sidePanel`

> The findings are shown in Chrome's side panel, next to the page they are
> about. The panel is the extension's entire interface: the list of findings,
> the controls for showing them on the page, and the conformance report. A
> pop-up would close on every click into the page, and reading a finding
> requires looking at the page it refers to.

### Host permission (`http://*/*`, `https://*/*`, optional)

> Declared as an optional host permission, so Chrome asks the user when they
> press Scan, not at install. The extension requests access for the origin of
> the page being scanned only; it falls back to all http/https sites only when
> Chrome hides the tab's address. It is needed because an accessibility check
> must read the page it is checking, and for the extension's one request to that
> site's own `/robots.txt` and `/llms.txt`. The user can withdraw it at any time
> on the extension's page in chrome://extensions. The extension does nothing on
> sites the user has not asked it to scan.

---

## Remote code

Answer: **No, I am not using remote code.**

> All code is contained in the package. Nothing is fetched, evaluated or
> imported as code at runtime: no `eval`, no `new Function`, no dynamic import.
> The extension makes one kind of network request: while scanning, it reads
> `/robots.txt` and `/llms.txt` from the scanned site's own origin, without
> cookies, as plain text data to check whether those files exist. That text is
> never executed and never sent anywhere. There is no `XMLHttpRequest`, no
> `WebSocket`, no analytics and no request to Ariada. The only other external
> addresses in the package are links to the published W3C specifications.

---

## Data usage

The three certifications can all be affirmed, and the data-collection section
should be left with nothing selected:

- **Not being sold to third parties** — true; nothing is collected, so there is
  nothing to sell.
- **Not being used or transferred for purposes unrelated to the single purpose**
  — true; nothing leaves the browser.
- **Not being used or transferred to determine creditworthiness or for lending**
  — true.

For "What user data do you plan to collect": select **nothing**. The extension
collects no personally identifiable information, no health information, no
financial information, no authentication information, no personal
communications, no location, no web history, and no user activity. Scan results
exist in the panel while it is open and are written to a file only when the
user chooses to save a report.

If a field requires a positive statement rather than an empty selection:

> This extension collects no user data. Page content is read in the page, in the
> browser, to produce the findings shown in the panel, and is never transmitted
> or stored. Cookie names (not values) and the page's HTML are read locally for
> the checks. The only request it makes is to the scanned site's own
> /robots.txt and /llms.txt; nothing is sent to Ariada or any third party.

---

## Privacy policy URL

<https://ariada.org/privacy>

The listing requires a reachable privacy-policy page; confirm that address
serves one before submitting.

---

## Checked against the code, 2026-12-05

| Claim | How it was checked |
|---|---|
| Three permissions plus optional hosts | `dist/manifest.json` `permissions`: `activeTab`, `scripting`, `sidePanel` |
| Host access is optional and per site | `optional_host_permissions`; `originPatternFor()` in `src/lib/trust.ts`, used by `ensureHostAccess()` |
| No remote code | no `eval` / `new Function` / dynamic import in `src/` or `dist/`; build is minified, not obfuscated, no source maps |
| Network | only `fetchOriginArtifacts()` in `src/lib/snapshot-capture.ts`: same-origin `/robots.txt` and `/llms.txt`, `credentials: 'omit'` |
| Nothing stored | no `chrome.storage` / `localStorage` use; `storage` permission removed |
| Cookie values not read | `readCookies()` keeps names only; password and hidden field values removed from the scanned HTML copy |
| Messages | background accepts capture requests only from the extension's own pages (`isTrustedSender`) |
