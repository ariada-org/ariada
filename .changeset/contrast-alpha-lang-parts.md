---
'@ariada-org/core-engine': patch
'@ariada-org/core-playwright': patch
---

Two false positives, both found on audiofirst.org:

- `wcag-1.4.3-contrast-minimum` composites translucent backgrounds (`rgba(255,255,255,0.04)` cards, tinted buttons) over what is behind them and mixes translucent text colours with their background. Before, the alpha was dropped, so light text on a dark translucent card measured 1.00:1 to 2.4:1. A ratio below 1.05 (text the same colour as its background) is now treated as a failed measurement and reported as needs-review, never as a serious finding. The pixel probe uses a constructed stylesheet so a strict `style-src` policy cannot stop it hiding the text.
- `ariada/banking/lang-matches-locale` leaves out text inside any element that carries its own non-empty `lang` (WCAG 3.1.2 Language of Parts), such as a native language name in a language list.
