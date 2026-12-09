import { describe, expect, it } from '@rstest/core';
import { airlockSync } from '../src/airlock-sync.ts';
import { panic } from '../src/panic.ts';
import { causeOf, err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import { settleSync } from '../src/settle-sync.ts';
import { expectEqual } from './support/expect-type.ts';
import { thrownBy } from './support/thrown-by.ts';

const NOT_ERRORS: readonly (readonly [string, unknown])[] = [
  ['undefined', undefined],
  ['null', null],
  ['a string', 'plain text'],
  ['the number 0', 0],
  ['a symbol', Symbol('boom')],
];

describe('kernel/cause-of', () => {
  it('[ACL-01] a failure gives its error, the very same object', () => {
    const error = new Error('bad');
    expect(Object.is(causeOf(err(error)), error)).toBe(true);
    const plain = { code: 'E1' };
    expect(Object.is(causeOf({ kind: 'failure', error: plain }), plain)).toBe(true);
  });

  it('[ACL-01] a failure whose error is undefined gives undefined', () => {
    expect(causeOf(err(undefined))).toBeUndefined();
  });

  for (const [label, thrown] of NOT_ERRORS) {
    it(`[ACL-02] a defect gives the defect even when it is not an Error: ${label}`, () => {
      expect(Object.is(causeOf({ kind: 'defect', defect: thrown }), thrown)).toBe(true);
    });
  }

  it('[ACL-02] a defect that is an Error gives that same Error', () => {
    const boom = new Error('boom');
    expect(Object.is(causeOf({ kind: 'defect', defect: boom }), boom)).toBe(true);
  });

  it('[ACL-03] an aborted result gives the reason', () => {
    const reason = new DOMException('stop', 'AbortError');
    expect(Object.is(causeOf({ kind: 'aborted', reason }), reason)).toBe(true);
  });

  it('[ACL-03] an aborted result with an undefined reason gives undefined', () => {
    expect(causeOf({ kind: 'aborted', reason: undefined })).toBeUndefined();
  });

  it('[ACL-04] the errors list is ignored for every kind', () => {
    const own = new Error('own');
    const lost = new Error('lost');
    expect(Object.is(causeOf({ kind: 'failure', error: own, errors: [lost] }), own)).toBe(true);
    expect(Object.is(causeOf({ kind: 'defect', defect: own, errors: [lost] }), own)).toBe(true);
    expect(Object.is(causeOf({ kind: 'aborted', reason: own, errors: [lost] }), own)).toBe(true);
  });

  it('[ACL-05] it accepts the narrowed shapes of err, airlockSync and settleSync with no type argument', () => {
    expectEqual<ReturnType<typeof causeOf>, unknown>();
    const failed = err('nope');
    expect(causeOf(failed)).toBe('nope');

    const boom = new Error('sync');
    const synced = airlockSync(
      () => panic(boom),
      () => undefined,
    );
    expect(synced.kind).toBe('defect');
    if (synced.kind === 'defect') expect(Object.is(causeOf(synced), boom)).toBe(true);

    const settled = settleSync(() => panic(boom));
    expect(settled.kind).toBe('defect');
    if (settled.kind === 'defect') expect(Object.is(causeOf(settled), boom)).toBe(true);
  });

  it('[ACL-05] an ok result is a type error, and at run time it falls to the exhaustive default', () => {
    const fine: Result<number, never> = ok(1);
    // @ts-expect-error -- an ok result has no cause, so the type refuses it
    const given: unknown = causeOf(fine);
    expect(given).toEqual(fine);
  });

  it('[ACL-07] panic of the cause of an aborted result throws the reason itself', async () => {
    const reason = new Error('stop');
    const aborted = { kind: 'aborted', reason } as const;
    expect(Object.is(await thrownBy(() => panic(causeOf(aborted))), reason)).toBe(true);
  });

  it('[ACL-07] panic of the cause of a defect keeps a non-Error value as it is', async () => {
    const defect = { kind: 'defect', defect: 'text' } as const;
    expect(await thrownBy(() => panic(causeOf(defect)))).toBe('text');
  });
});
