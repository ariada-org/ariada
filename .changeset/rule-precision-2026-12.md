---
'@ariada-org/core-engine': patch
'@ariada-org/core-playwright': patch
---

Precision fixes found by checking every serious rule against the real DOM of six Swedish municipal sites:

- `ariada/ebooks/reading-content-has-lang` honours an inherited `lang` (the `<html lang>` above the article), so it no longer fires on every page that has an `<article>`.
- `ariada/statement/skip-link-from-every-page` recognises "Till innehållet", "Gå till huvudinnehåll" and similar wording, and looks at the first links of the document.
- `ariada/statement/page-link-from-footer` also recognises the statement link by its visible text (CMS addresses such as `/link/<id>.aspx`).
- `ariada/checkout/error-identification` only looks inside checkout forms.
- `ariada/banking/locale-fallback` needs a paragraph to read as English, not just to be plain ASCII (Swedish text often has no å, ä, ö).
- `wcag-1.4.3-contrast-minimum` skips disabled and aria-disabled controls, which WCAG 1.4.3 exempts.
- New rule `ariada/parsing/duplicate-id` (WCAG 4.1.1, EN 301 549 9.4.1.1): axe-core no longer reports duplicate ids, EN 301 549 v3.2.1 still requires them unique.
