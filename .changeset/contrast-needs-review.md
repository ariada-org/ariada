---
'@ariada-org/core-playwright': patch
'@ariada-org/core-engine': patch
---

Stop reporting false serious colour-contrast violations.

axe-core's `incomplete` results ("needs manual review") were mapped to findings
with the rule's own severity, so every question axe could not answer was
reported as serious. They are now `needsReview` findings at `minor` severity.

The computed-colour contrast pass no longer judges elements nobody sees
(`display:none`, `visibility:hidden`, opacity 0, zero size, inside `[inert]` or
`aria-hidden="true"`) or containers with no text of their own. Text over a
background image, a painted pseudo-element or an overlapping positioned layer
is reported as needs-review instead of a violation, and no longer closes an
undecided axe question on the strength of a colour that is not what the user
sees.
