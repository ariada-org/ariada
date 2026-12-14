// SPDX-License-Identifier: EUPL-1.2
/**
 * B9.1 — feedback-channel check from an existing artifact, without sending
 * anything.
 *
 * Criteria (USER_STORIES_2026-08-01.md, B9.1):
 *   1. presence of the DOS-lagen feedback channel is checked;
 *   2. the check sends no message — passive observation of the artifact only
 *      (INDEX.md rule 2), so this function is pure string/object inspection
 *      with no I/O of any kind;
 *   3. a phone-only channel is flagged separately.
 *
 * The verdict is about what the artifact *states*: a valid e-mail address or
 * a feedback-form URL inside the feedback section. Reachability over the
 * network is deliberately not probed — that would be an active check.
 */
import type { ReportMeta } from '@ariada-org/evidence-emitter';
import { describe, expect, it } from 'vitest';

import { checkFeedbackChannel } from './feedback-channel.js';
import { generateStatement } from './generate.js';

const meta: ReportMeta = {
  productName: 'Examplekommunens webbplats',
  productVersion: '1.0.0',
  evaluator: 'Agonist Development AB',
  evaluatorContact: 'a11y@examplekommun.se',
  evaluationDate: '2026-12-11',
  scope: 'https://www.examplekommun.se',
  methodology: 'Automatisk kontroll följd av manuell granskning',
};

const baseOptions = {
  locale: 'sv' as const,
  jurisdiction: 'SE' as const,
  authorityEmail: 'tillganglighet@examplekommun.se',
  organisation: 'Examplekommunen',
  feedbackUrl: 'https://www.examplekommun.se/synpunkter',
};

describe('B9.1 checkFeedbackChannel over a generated statement', () => {
  it('finds the e-mail and form channels in a complete Swedish statement', () => {
    const statement = generateStatement([], meta, baseOptions);
    const check = checkFeedbackChannel(statement);
    expect(check.present).toBe(true);
    expect(check.hasEmail).toBe(true);
    expect(check.hasFormUrl).toBe(true);
    expect(check.phoneOnly).toBe(false);
    expect(check.emails).toContain('tillganglighet@examplekommun.se');
    expect(check.formUrls).toContain('https://www.examplekommun.se/synpunkter');
    expect(check.enforcementLinkPresent).toBe(true);
  });

  it('finds the channels in MDX output too (autolinks, no mailto:)', () => {
    const statement = generateStatement([], meta, { ...baseOptions, format: 'mdx' });
    const check = checkFeedbackChannel(statement);
    expect(check.present).toBe(true);
    expect(check.hasEmail).toBe(true);
    expect(check.hasFormUrl).toBe(true);
    expect(check.emails).toContain('tillganglighet@examplekommun.se');
    expect(check.formUrls).toContain('https://www.examplekommun.se/synpunkter');
  });

  it('reports no channel when the statement carries only empty mailto/href placeholders', () => {
    const statement = generateStatement([], meta, {
      ...baseOptions,
      authorityEmail: '',
      feedbackUrl: '',
    });
    // The generator must not emit empty links pretending to be channels.
    expect(statement.body).not.toContain('href=""');
    expect(statement.body).not.toMatch(/mailto:\s*"/);
    const check = checkFeedbackChannel(statement);
    expect(check.present).toBe(false);
    expect(check.hasEmail).toBe(false);
    expect(check.hasFormUrl).toBe(false);
    expect(check.emails).toEqual([]);
    expect(check.formUrls).toEqual([]);
    expect(check.phoneOnly).toBe(false);
  });

  it('accepts an e-mail-only channel without inventing a form URL', () => {
    const statement = generateStatement([], meta, {
      ...baseOptions,
      feedbackUrl: '',
    });
    const check = checkFeedbackChannel(statement);
    expect(check.present).toBe(true);
    expect(check.hasEmail).toBe(true);
    expect(check.hasFormUrl).toBe(false);
    expect(check.phoneOnly).toBe(false);
  });

  it('is pure: same input, same verdict, input unmodified', () => {
    const statement = generateStatement([], meta, baseOptions);
    const before = statement.body;
    const first = checkFeedbackChannel(statement);
    const second = checkFeedbackChannel(statement);
    expect(second).toEqual(first);
    expect(statement.body).toBe(before);
  });
});

describe('B9.1 checkFeedbackChannel over hand-written artifacts', () => {
  it('flags a telephone-only feedback section separately', () => {
    const body = `<!doctype html><html lang="sv"><body><main>
      <section aria-labelledby="feedback">
        <h2 id="feedback">Synpunkter och kontakt</h2>
        <p>Ring oss om du hittar innehåll som inte är tillgängligt.</p>
        <ul><li>Telefon: <a href="tel:+468123456">08-123 456</a></li></ul>
      </section>
    </main></body></html>`;
    const check = checkFeedbackChannel(body);
    expect(check.present).toBe(false);
    expect(check.phoneOnly).toBe(true);
    expect(check.phones.length).toBeGreaterThan(0);
  });

  it('does not count scope or enforcement links as a feedback channel', () => {
    const body = `<!doctype html><html lang="sv"><body><main>
      <p><a href="https://www.examplekommun.se">https://www.examplekommun.se</a></p>
      <section aria-labelledby="enforcement">
        <h2 id="enforcement">Tillsyn</h2>
        <p><a href="https://www.digg.se/tillgangligheten-till-digital-offentlig-service">DIGG</a></p>
      </section>
    </main></body></html>`;
    const check = checkFeedbackChannel(body);
    expect(check.present).toBe(false);
    expect(check.hasFormUrl).toBe(false);
    expect(check.enforcementLinkPresent).toBe(true);
  });

  it('ignores empty and fragment placeholders in a feedback section', () => {
    const body = `<section aria-labelledby="feedback"><h2 id="feedback">Feedback</h2>
      <ul>
        <li>Email: <a href="mailto:">x</a></li>
        <li>Contact form: <a href="#">form</a></li>
      </ul></section>`;
    const check = checkFeedbackChannel(body);
    expect(check.present).toBe(false);
    expect(check.emails).toEqual([]);
    expect(check.formUrls).toEqual([]);
  });
});
