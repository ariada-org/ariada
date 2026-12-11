---
'@ariada-org/core-playwright': patch
'@ariada-org/core-engine': patch
'@ariada-org/cli': patch
---

Capture in two phases: cookies, the network log and transferred bytes are recorded before the consent banner is accepted, and only then is the banner clicked so the accessibility snapshot sees the page behind it. Privacy "before consent" findings and the sustainability weight and third-party numbers now describe what a visitor who has not consented receives. The snapshot carries `consent` (UI found, clicked, post-consent weight as information) and `preConsentHtml`.
