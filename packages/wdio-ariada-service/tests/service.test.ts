// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// The service is the part of this package that decides WHEN a scan happens and
// what is done with the answer, and it is testable without a browser because the
// scan itself is replaced here. The capture belongs to the adapter and needs a
// real session; the decisions do not.
//
// The case worth reading first is the one about the re-entrancy flag being
// cleared when the policy raises. The service refuses to scan while a scan is in
// flight, which is right — the hook it runs from can fire during its own work.
// If that flag were left standing after a failure, every later scan in the run
// would return without doing anything and without saying so, and the report at
// the end would show one violation on a suite that has hundreds. A test suite
// that quietly stops testing is the worst shape this package could take, so it
// is held on its own.

import { describe, expect, it, vi, beforeEach } from 'vitest';

import AriadaService, { AriadaPolicyError } from '../src/index.js';
import type { AriadaWdioBrowser } from '../src/types.js';

const runAriadaScan = vi.hoisted(() => vi.fn());
vi.mock('../src/scan-adapter.js', () => ({ runAriadaScan }));

type AnyRecord = Record<string, unknown>;

function result(over: AnyRecord = {}): AnyRecord {
  return {
    url: 'https://example.org/',
    scanId: 's-1',
    exitCode: 0,
    mode: 'ax-tree',
    domSource: 'cdp',
    summary: { total: 0, byImpact: { critical: 0, serious: 0, moderate: 0, minor: 0 } },
    findings: [],
    blockingCount: 0,
    outputDir: '/tmp/out',
    artifactPath: '/tmp/out/scan.json',
    ...over,
  };
}

function finding(severity: string, ruleId = 'color-contrast'): AnyRecord {
  return { ruleId, severity, message: 'm', element: { selector: 'div.a' } };
}

const browser = {} as AriadaWdioBrowser;

/**
 * The error a promise rejected with, typed as an error.
 *
 * Written out rather than `.catch((e: Error) => e)`: that gives the compiler a
 * union with the resolved value, which here is void, and every reading of the
 * message becomes an error about a property on void.
 */
async function catchError(p: Promise<unknown>): Promise<Error> {
  try {
    await p;
  } catch (e) {
    return e as Error;
  }
  throw new Error('expected the promise to reject, and it did not');
}

beforeEach(() => {
  runAriadaScan.mockReset();
  runAriadaScan.mockResolvedValue(result());
});

/** A service already told about its browser, with its log captured. */
function makeService(options: AnyRecord = {}) {
  const lines: string[] = [];
  const s = new AriadaService({ log: (l: string) => void lines.push(l), ...options } as never);
  s.before(undefined, [], browser);
  return { s, lines };
}

describe('knowing whether it may scan at all', () => {
  it('refuses to scan before it has been given a session, and says which hook did not run', async () => {
    const s = new AriadaService({ log: () => {} } as never);
    await expect(s.afterTest({} as never, undefined, {} as never)).rejects.toThrow(
      /before hook did not run/,
    );
  });

  it('scans after a test by default', async () => {
    const { s } = makeService();
    await s.afterTest({ title: 'a test' } as never, undefined, {} as never);
    expect(runAriadaScan).toHaveBeenCalledTimes(1);
  });

  it('does not scan after a test when told not to', async () => {
    const { s } = makeService({ scanAfterTest: false });
    await s.afterTest({ title: 'a test' } as never, undefined, {} as never);
    expect(runAriadaScan).not.toHaveBeenCalled();
  });

  it('does not scan after a command unless asked', async () => {
    const { s } = makeService();
    await s.afterCommand('click', undefined, undefined);
    expect(runAriadaScan).not.toHaveBeenCalled();
  });

  it('scans after every command when told true', async () => {
    const { s } = makeService({ scanAfterCommand: true });
    await s.afterCommand('click', undefined, undefined);
    expect(runAriadaScan).toHaveBeenCalledTimes(1);
  });

  it('scans only after the commands it was given by name', async () => {
    const { s } = makeService({ scanAfterCommand: ['navigateTo'] });
    await s.afterCommand('click', undefined, undefined);
    expect(runAriadaScan).not.toHaveBeenCalled();
    await s.afterCommand('navigateTo', undefined, undefined);
    expect(runAriadaScan).toHaveBeenCalledTimes(1);
  });
});

describe('not scanning inside its own scan', () => {
  it('declines a second scan while one is in flight', async () => {
    // The hook this runs from can fire because of the scan itself.
    const { s } = makeService({ scanAfterCommand: true });
    runAriadaScan.mockImplementation(async () => {
      await s.afterCommand('getUrl', undefined, undefined);
      return result();
    });
    await s.afterCommand('navigateTo', undefined, undefined);
    expect(runAriadaScan).toHaveBeenCalledTimes(1);
  });

  it('declines it on the path that has no guard of its own either', async () => {
    // Two guards stand in front of this, one per hook, and only one of them is
    // in the scan itself. The command hook checks before it calls, so a test
    // written through that hook holds the outer guard and leaves the inner one
    // unexercised — which is what a removal check found: taking the inner guard
    // out changed nothing. The test hook does not check, so it reaches it.
    const { s } = makeService();
    runAriadaScan.mockImplementation(async () => {
      await s.afterTest({ title: 'nested' } as never, undefined, {} as never);
      return result();
    });
    await s.afterTest({ title: 'outer' } as never, undefined, {} as never);
    expect(runAriadaScan).toHaveBeenCalledTimes(1);
  });

  it('is ready to scan again after one that raised on policy', async () => {
    // Held on its own, because the alternative is a suite that quietly stops
    // testing: every later scan would return without doing anything and without
    // saying so, and the report would show one violation on a run with hundreds.
    const { s } = makeService();
    runAriadaScan.mockResolvedValue(result({ exitCode: 1, blockingCount: 1, findings: [finding('critical')] }));
    await expect(s.afterTest({ title: 'one' } as never, undefined, {} as never)).rejects.toBeInstanceOf(
      AriadaPolicyError,
    );
    runAriadaScan.mockResolvedValue(result());
    await s.afterTest({ title: 'two' } as never, undefined, {} as never);
    expect(runAriadaScan).toHaveBeenCalledTimes(2);
  });

  it('is ready to scan again after one that threw for any other reason', async () => {
    const { s } = makeService();
    runAriadaScan.mockRejectedValueOnce(new Error('capture failed'));
    await expect(s.afterTest({ title: 'one' } as never, undefined, {} as never)).rejects.toThrow(
      /capture failed/,
    );
    await s.afterTest({ title: 'two' } as never, undefined, {} as never);
    expect(runAriadaScan).toHaveBeenCalledTimes(2);
  });
});

describe('where each scan writes', () => {
  function writtenTo(): string {
    return String((runAriadaScan.mock.calls.at(-1)?.[1] as AnyRecord)['outputDir']);
  }

  it('numbers the runs so two scans never share a directory', async () => {
    const { s } = makeService();
    await s.afterTest({ title: 'first' } as never, undefined, {} as never);
    const a = writtenTo();
    await s.afterTest({ title: 'second' } as never, undefined, {} as never);
    expect(writtenTo()).not.toBe(a);
    expect(a).toMatch(/001-aftertest-first$/);
    expect(writtenTo()).toMatch(/002-aftertest-second$/);
  });

  it('turns a title into something a filesystem accepts', async () => {
    const { s } = makeService();
    await s.afterTest({ title: 'Login / sign-up  ✱ flow!' } as never, undefined, {} as never);
    expect(writtenTo()).toMatch(/001-aftertest-login-sign-up-flow$/);
  });

  it('gives a nameless run a name rather than an empty path segment', async () => {
    const { s } = makeService();
    await s.afterTest({ title: '✱✱✱' } as never, undefined, {} as never);
    expect(writtenTo()).toMatch(/001-aftertest-scan$/);
  });

  it('shortens a title that would otherwise make an unusable path', async () => {
    const { s } = makeService();
    await s.afterTest({ title: 'a'.repeat(200) } as never, undefined, {} as never);
    const tail = writtenTo().split('/').at(-1) ?? '';
    expect(tail.length).toBeLessThanOrEqual('001-aftertest-'.length + 80);
  });

  it('prefers the full title of a test over its own short one', async () => {
    const { s } = makeService();
    await s.afterTest({ title: 'short', fullTitle: 'suite short' } as never, undefined, {} as never);
    expect(writtenTo()).toMatch(/aftertest-suite-short$/);
  });

  it('falls back to a stated name when a test has neither', async () => {
    const { s } = makeService();
    await s.afterTest({} as never, undefined, {} as never);
    expect(writtenTo()).toMatch(/aftertest-unnamed-test$/);
  });

  it('writes beneath the directory it was configured with', async () => {
    const { s } = makeService({ outputDir: '/tmp/somewhere' });
    await s.afterTest({ title: 'x' } as never, undefined, {} as never);
    expect(writtenTo()).toMatch(/^\/tmp\/somewhere\//);
  });
});

describe('what it does with the answer', () => {
  it('keeps every result, with the hook and label that produced it', async () => {
    const { s } = makeService();
    await s.afterTest({ title: 'a test' } as never, undefined, {} as never);
    expect(s.results).toHaveLength(1);
    expect(s.results[0]).toMatchObject({ hook: 'afterTest', label: 'a test' });
  });

  it('attaches the result to the objects the runner passed in', async () => {
    const test: AnyRecord = { title: 'a test' };
    const outcome: AnyRecord = {};
    const { s } = makeService();
    await s.afterTest(test as never, undefined, outcome as never);
    expect(test['ariada']).toBe(s.results[0]);
    expect(outcome['ariada']).toBe(s.results[0]);
  });

  it('still reports when the runner hands it something it cannot write to', async () => {
    // Frozen runner objects are ordinary. Losing the whole scan over one is not.
    const frozen = Object.freeze({ title: 'a test' });
    const { s, lines } = makeService();
    await expect(
      s.afterTest(frozen as never, undefined, {} as never),
    ).resolves.toBeUndefined();
    expect(lines[0]).toMatch(/^ARIADA_WDIO_REPORT /);
  });

  it('prints one machine-readable line per scan', async () => {
    const { s, lines } = makeService();
    await s.afterTest({ title: 'a test' } as never, undefined, {} as never);
    expect(lines).toHaveLength(1);
    const [, json] = lines[0]!.split('ARIADA_WDIO_REPORT ');
    expect(JSON.parse(json!)).toMatchObject({ hook: 'afterTest', url: 'https://example.org/' });
  });

  it('hands the result to a caller that asked for it, and waits for them', async () => {
    const order: string[] = [];
    const { s } = makeService({
      onResult: async () => {
        await new Promise((r) => setTimeout(r, 5));
        order.push('onResult');
      },
    });
    await s.afterTest({ title: 'a test' } as never, undefined, {} as never);
    order.push('after');
    expect(order).toEqual(['onResult', 'after']);
  });
});

describe('the policy', () => {
  it('raises by default when the scan says the gate failed', async () => {
    const { s } = makeService();
    runAriadaScan.mockResolvedValue(result({ exitCode: 1, blockingCount: 2, findings: [finding('critical')] }));
    await expect(s.afterTest({ title: 't' } as never, undefined, {} as never)).rejects.toBeInstanceOf(
      AriadaPolicyError,
    );
  });

  it('stays quiet when told not to fail, and still records the result', async () => {
    const { s } = makeService({ failOnViolation: false });
    runAriadaScan.mockResolvedValue(result({ exitCode: 1, blockingCount: 2 }));
    await expect(s.afterTest({ title: 't' } as never, undefined, {} as never)).resolves.toBeUndefined();
    expect(s.results).toHaveLength(1);
  });

  it('says how many blocked, where, and where the report is', async () => {
    const { s } = makeService();
    runAriadaScan.mockResolvedValue(
      result({ exitCode: 1, blockingCount: 3, findings: [finding('serious', 'image-alt')] }),
    );
    const error = await catchError(s.afterTest({ title: 't' } as never, undefined, {} as never));
    expect(error.message).toContain('3 blocking violation');
    expect(error.message).toContain('https://example.org/');
    expect(error.message).toContain('image-alt [serious] div.a');
    expect(error.message).toContain('/tmp/out/scan.json');
  });

  it('names ten findings at most, rather than a wall of them', async () => {
    const { s } = makeService();
    const many = Array.from({ length: 15 }, (_, i) => finding('critical', `r${i}`));
    runAriadaScan.mockResolvedValue(result({ exitCode: 1, blockingCount: 15, findings: many }));
    const error = await catchError(s.afterTest({ title: 't' } as never, undefined, {} as never));
    expect(error.message).toContain('r9');
    expect(error.message).not.toContain('r10 ');
  });

  it('leaves the minor findings out of the message but not out of the count', async () => {
    const { s } = makeService();
    runAriadaScan.mockResolvedValue(
      result({ exitCode: 1, blockingCount: 1, findings: [finding('minor', 'landmark')] }),
    );
    const error = await catchError(s.afterTest({ title: 't' } as never, undefined, {} as never));
    expect(error.message).toContain('1 blocking violation');
    expect(error.message).not.toContain('landmark');
  });

  it('carries the whole result on the error, so a caller need not parse the message', async () => {
    const { s } = makeService();
    runAriadaScan.mockResolvedValue(result({ exitCode: 1, blockingCount: 1 }));
    const error = (await s
      .afterTest({ title: 't' } as never, undefined, {} as never)
      .catch((e: unknown) => e)) as AriadaPolicyError;
    expect(error.result).toMatchObject({ blockingCount: 1, hook: 'afterTest' });
  });
});

describe('passing the threshold along', () => {
  it('gives the scan the threshold it was configured with', async () => {
    const { s } = makeService({ severityThreshold: 'critical' });
    await s.afterTest({ title: 't' } as never, undefined, {} as never);
    expect((runAriadaScan.mock.calls[0]?.[1] as AnyRecord)['severityThreshold']).toBe('critical');
  });

  it('says nothing about the threshold when it was given none', async () => {
    // Absent rather than undefined: the adapter's own default is what should
    // apply, and an explicit undefined would look like a caller's choice.
    const { s } = makeService();
    await s.afterTest({ title: 't' } as never, undefined, {} as never);
    const options = runAriadaScan.mock.calls[0]?.[1] as AnyRecord;
    expect(Object.hasOwn(options, 'severityThreshold')).toBe(false);
  });
});
