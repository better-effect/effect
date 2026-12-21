import { op, panic, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { TrackerError } from '@better-effect/zf-model/internal/errors.ts';
import { errorText, readOf } from '@better-effect/zf-model/internal/tracker-read.ts';
import { valueOf } from '@better-effect/zf-process-rules/testkit';

const DENIED = new TrackerError({
  message: 'denied',
  class: 'permission-denied',
  status: 403,
  write: false,
});

describe('tracker-read: unit tests generated from this BDD description: Given a tracker read that can succeed or fail with a tracker error, When readOf settles it, Then a success becomes an ok value, a tracker error becomes a not ok value that keeps the error, errorText joins the class and the message, and a defect is not swallowed', () => {
  it('[ADTR-01] a success gives an ok value (valid)', async () => {
    const source = op('source')(async () => Promise.resolve(7));
    expect(valueOf(await run(readOf(source)))).toStrictEqual({ ok: true, value: 7 });
  });

  it('[ADTR-02] a tracker error gives a not ok value that keeps the same error (invalid)', async () => {
    const source = op<{ errors: TrackerError }>('source')(async (ctx): Promise<number> => {
      await Promise.resolve();
      return ctx.fail(DENIED);
    });
    const settled = valueOf(await run(readOf(source)));
    expect(settled.ok).toBe(false);
    expect(settled.ok ? undefined : settled.error).toBe(DENIED);
  });

  it('[ADTR-03] errorText joins the class and the message (valid)', () => {
    expect(errorText(DENIED)).toBe('permission-denied: denied');
  });

  it('[ADTR-04] an empty message still gives the class and the colon (exceptional)', () => {
    const empty = new TrackerError({
      message: '',
      class: 'permission-denied',
      status: undefined,
      write: true,
    });
    expect(errorText(empty)).toBe('permission-denied: ');
  });

  it('[ADTR-05] a thrown defect is not turned into a value (exceptional)', async () => {
    const source = op('source')(async (): Promise<number> => {
      await Promise.resolve();
      return panic(new Error('boom'));
    });
    const result = await run(readOf(source));
    expect(result.kind).toBe('defect');
  });
});
