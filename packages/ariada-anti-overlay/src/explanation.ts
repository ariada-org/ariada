// SPDX-License-Identifier: EUPL-1.2
/**
 * Editor-facing explanation for a detected overlay widget (B2.5).
 *
 * `detectOverlays()` stays detection-only and non-prescriptive. This
 * module is the additive, opt-in surface composed on top of its
 * report: it names what was detected (the only supplier-specific
 * fact asserted), explains in neutral terms what such widgets do
 * and do not do, states that the duty stays with the site owner,
 * and lists the first three steps for replacing the widget with
 * fixes in the source. No verdict on conformance is issued —
 * presence of a widget is a measurement, not a conclusion.
 */

import { CITATION_DISCLAIMER } from './citations.js';
import { REGISTRY } from './signatures/index.js';
import type {
  ExplanationLanguage,
  OverlayExplanation,
  OverlayReport,
} from './types.js';

const DISPLAY_NAME_BY_ID: ReadonlyMap<string, string> = new Map(
  REGISTRY.map((v) => [v.id, v.displayName]),
);

interface ExplanationCopy {
  readonly does: string;
  readonly doesNotDo: string;
  readonly dutyRemains: string;
  readonly replacementSteps: readonly [string, string, string];
}

const COPY_EN: ExplanationCopy = {
  does:
    'A third-party accessibility widget is present on this page. Widgets like this usually run in the visitor\'s browser and change how the page is presented at runtime, without changing the underlying markup.',
  doesNotDo:
    'It does not by itself repair the underlying markup or content: the same barriers can still be present in the source, for example missing text alternatives, unlabelled form fields or weak contrast.',
  dutyRemains:
    'The duty to make the service accessible stays with the site owner — in Sweden, DOS-lagen (Lag om tillgänglighet till digital offentlig service) for public bodies and the European Accessibility Act rules for covered products and services. A widget\'s presence says nothing by itself about whether that duty is met.',
  replacementSteps: [
    'Measure without the widget: switch it off (or use a clean browser profile), run an accessibility scan again and save the findings list — that list is the real backlog.',
    'Fix the source: add text alternatives to images, label form fields, fix contrast and keyboard order in the templates themselves, not in a runtime overlay.',
    'Remove the widget, retest with a keyboard and a screen reader, publish or update the accessibility statement, and keep re-checking on a schedule.',
  ],
};

const COPY_SV: ExplanationCopy = {
  does:
    'En tredjepartswidget för tillgänglighet finns på den här sidan. Sådana widgetar körs vanligtvis i besökarens webbläsare och ändrar hur sidan presenteras medan den visas, utan att ändra den underliggande markupen.',
  doesNotDo:
    'Den reparerar inte i sig den underliggande markupen eller innehållet: samma hinder kan fortfarande finnas i källkoden, till exempel saknade textalternativ, formulärfält utan etikett eller svag kontrast.',
  dutyRemains:
    'Skyldigheten att göra tjänsten tillgänglig ligger kvar hos webbplatsens ägare — i Sverige DOS-lagen (lag om tillgänglighet till digital offentlig service) för offentliga aktörer och reglerna i European Accessibility Act för berörda produkter och tjänster. Att en widget finns säger i sig ingenting om skyldigheten är uppfylld.',
  replacementSteps: [
    'Mät utan widgeten: stäng av den (eller använd en ren webbläsarprofil), kör en tillgänglighetskontroll igen och spara fynden — listan är det verkliga arbetet som återstår.',
    'Åtgärda källan: lägg till textalternativ för bilder, etiketter för formulärfält, rätta kontrast och tangentbordsordning i själva mallarna, inte i en overlay vid körning.',
    'Ta bort widgeten, testa om med tangentbord och skärmläsare, publicera eller uppdatera tillgänglighetsredogörelsen och följ upp regelbundet.',
  ],
};

/**
 * Build the plain-language explanation for an {@link OverlayReport}.
 *
 * @param report Output of `detectOverlays()` (or any report-shaped value).
 * @param language Explanation language; defaults to English. Swedish
 *   copy is provided for the same fields.
 */
export function explainOverlay(
  report: OverlayReport,
  language: ExplanationLanguage = 'en',
): OverlayExplanation {
  const disclaimer = report.citations?.disclaimer ?? CITATION_DISCLAIMER;
  const vendorNames = (report.vendorsDetected ?? []).map(
    (hit) => DISPLAY_NAME_BY_ID.get(hit.vendor) ?? hit.vendor,
  );

  if (vendorNames.length === 0) {
    return {
      detected: false,
      vendorNames: [],
      does: '',
      doesNotDo: '',
      dutyRemains: '',
      replacementSteps: [],
      disclaimer,
    };
  }

  const copy = language === 'sv' ? COPY_SV : COPY_EN;
  return {
    detected: true,
    vendorNames: Object.freeze(vendorNames),
    does: copy.does,
    doesNotDo: copy.doesNotDo,
    dutyRemains: copy.dutyRemains,
    replacementSteps: Object.freeze([...copy.replacementSteps]),
    disclaimer,
  };
}
