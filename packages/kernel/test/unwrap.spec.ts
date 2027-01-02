import { describe, expect, it } from '@rstest/core';
import { NamedError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import { err, ok, unwrap } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import { run } from '../src/run.ts';
import { thrownBy } from './support/thrown-by.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}

function ownKeys(value: unknown): readonly PropertyKey[] {
  return typeof value === 'object' && value !== null ? Reflect.ownKeys(value) : [];
}

describe('core/unwrap', () => {
  it('[DL-62] an ok result gives its value', () => {
    expect(unwrap(ok(42))).toBe(42);
    const payload = { id: 7 };
    expect(Object.is(unwrap(ok(payload)), payload)).toBe(true);
  });

  it('[DL-62] ok(undefined) gives undefined without throwing', () => {
    const empty: Result<number | undefined, never> = ok(undefined);
    expect(unwrap(empty)).toBeUndefined();
  });

  it('[DL-62] a failure that is an Error is thrown as it is', async () => {
    const f = new NotFound({ id: '1' });
    expect(Object.is(await thrownBy(() => unwrap(err(f))), f)).toBe(true);
  });

  const plain: readonly [string, unknown][] = [
    ['"text"', 'text'],
    ['0', 0],
    ['undefined', undefined],
    ['null', null],
    ['a plain object', { code: 'bad' }],
  ];
  for (const [label, value] of plain) {
    it(`[regression] [DL-62] a failure that is not an Error is thrown as an UnwrapError with its cause and message: ${label}`, async () => {
      const thrown = await thrownBy(() => unwrap(err(value)));
      expect(thrown).toBeInstanceOf(Error);
      expect(thrown instanceof Error ? thrown.name : undefined).toBe('UnwrapError');
      expect(thrown instanceof Error ? thrown.message : undefined).toBe('unwrap: typed failure');
      expect(thrown instanceof Error && Object.is(thrown.cause, value)).toBe(true);
    });
  }

  const defects: readonly [string, unknown][] = [
    ['new Error("boom")', new Error('boom')],
    ['"plain"', 'plain'],
  ];
  for (const [label, value] of defects) {
    it(`[DL-62] a defect is thrown as the same object: ${label}`, async () => {
      const result: Result<number, never> = { kind: 'defect', defect: value };
      expect(Object.is(await thrownBy(() => unwrap(result)), value)).toBe(true);
    });
  }

  it('[DL-62] an aborted result throws its reason', async () => {
    const r = new Error('stop');
    const result: Result<number, never> = { kind: 'aborted', reason: r };
    expect(Object.is(await thrownBy(() => unwrap(result)), r)).toBe(true);
  });

  it('[DL-62] the errors list is not attached to the thrown object', async () => {
    const f = new Error('f');
    const d = new Error('d');
    const r = new Error('r');
    const results: readonly [Result<number, Error>, Error][] = [
      [{ kind: 'failure', error: f, errors: ['lost'] }, f],
      [{ kind: 'defect', defect: d, errors: ['lost'] }, d],
      [{ kind: 'aborted', reason: r, errors: ['lost'] }, r],
    ];
    for (const [result, own] of results) {
      const before = ownKeys(own);
      const thrown = await thrownBy(() => unwrap(result));
      expect(Object.is(thrown, own)).toBe(true);
      expect(ownKeys(thrown)).toStrictEqual(before);
      for (const key of ['errors', 'suppressed', 'cause']) {
        expect(Object.hasOwn(own, key)).toBe(false);
      }
    }
  });

  it('[DL-62] unwrap at the edge of run', async () => {
    const n = new NotFound({ id: '9' });
    const seven = op('seven')(async () => Promise.resolve(7));
    const missing = op<{ errors: NotFound }>('missing')(async (ctx) =>
      Promise.resolve(ctx.fail(n)),
    );
    expect(unwrap(await run(seven))).toBe(7);
    const result = await run(missing);
    expect(Object.is(await thrownBy(() => unwrap(result)), n)).toBe(true);
  });

  it('[types:DL-62] unwrap takes a Result only', () => {
    const r: Result<number, string> = ok(1);
    const value: number = unwrap(r);
    expect(value).toBe(1);
    const target = op('target')(async () => Promise.resolve(1));
    // @ts-expect-error -- a Promise of a result is not a Result
    const fromPromise = (): unknown => unwrap(Promise.resolve(r));
    // @ts-expect-error -- an op is not a Result
    const fromOp = (): unknown => unwrap(target);
    expect([fromPromise, fromOp]).toHaveLength(2);
  });
});
