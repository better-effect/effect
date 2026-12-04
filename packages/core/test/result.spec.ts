import { isDeepStrictEqual, inspect } from 'node:util';
import { describe, expect, it } from '@rstest/core';
import { err, ok } from '../src/index.ts';
import type { Result } from '../src/index.ts';

class TaggedFailure extends Error {
  readonly _tag = 'TaggedFailure';
}

function readBranches(r: Result<number, string>): number | string {
  if (r.kind === 'ok') {
    const v: number = r.value;
    return v;
  }
  if (r.kind !== 'failure') throw new Error(`unexpected ${r.kind}`);
  const e: string = r.error;
  // @ts-expect-error value is not readable outside the narrowing
  const outside: unknown = r.value;
  expect(outside).toBeUndefined();
  return e;
}

const defect: Result<number, string> = { kind: 'defect', defect: 1 };
const aborted: Result<number, string> = { kind: 'aborted', reason: 'x', errors: ['e'] };

function lostCount(lost: readonly unknown[] | undefined): string {
  return String(lost?.length ?? 0);
}

function readKinds(r: Result<number, string>): string {
  switch (r.kind) {
    case 'ok':
      return `ok:${String(r.value)}`;
    case 'failure': {
      const lost: readonly unknown[] | undefined = r.errors;
      return `failure:${r.error}:${lostCount(lost)}`;
    }
    case 'defect': {
      const thrown: unknown = r.defect;
      const lost: readonly unknown[] | undefined = r.errors;
      return `defect:${String(thrown)}:${lostCount(lost)}`;
    }
    case 'aborted': {
      const reason: unknown = r.reason;
      const lost: readonly unknown[] | undefined = r.errors;
      return `aborted:${String(reason)}:${lostCount(lost)}`;
    }
    default: {
      const rest: never = r;
      return rest;
    }
  }
}

describe('core/result', () => {
  it('[B-Result-coreother04-01] ok builds the success branch', () => {
    const r = ok(42);
    expect(r).toEqual({ kind: 'ok', value: 42 });
    expect(Object.keys(r)).toEqual(['kind', 'value']);
  });

  it('[B-Result-coreother04-01] err builds the failure branch', () => {
    const r = err('e');
    expect(r).toEqual({ kind: 'failure', error: 'e' });
    expect(Object.keys(r)).toEqual(['kind', 'error']);
  });

  it('[B-Result-coreother04-01] value and error are held by reference', () => {
    const payload = { id: 7 };
    const boom = new Error('boom');
    expect(Object.is(ok(payload).value, payload)).toBe(true);
    expect(Object.is(err(boom).error, boom)).toBe(true);
  });

  it('[types:B-Result-coreother04-01] testing the kind narrows the branch at compile time', () => {
    expect(readBranches(ok(1))).toBe(1);
    expect(readBranches(err('x'))).toBe('x');
  });

  it('[B-Result-coreother04-02] ok(undefined) is the empty success', () => {
    const r = ok(undefined);
    expect(isDeepStrictEqual(r, { kind: 'ok', value: undefined })).toBe(true);
    expect(Object.keys(r)).toContain('value');
  });

  it('[B-Result-coreother04-02] err(undefined) is the empty failure', () => {
    expect(isDeepStrictEqual(err(undefined), { kind: 'failure', error: undefined })).toBe(true);
  });

  it('[B-Result-coreother04-02] there is no separate none or void success', async () => {
    const core = await import('../src/index.ts');
    // the full surface is pinned by the index spec; here only the Result builders matter
    const keys = Object.keys(core);
    expect(keys).toEqual(expect.arrayContaining(['err', 'ok']));
    expect(
      keys.filter((key) => /^(none|void|unit|empty|succeed|success|failure|some|just)$/i.test(key)),
    ).toEqual([]);
    expect(ok(0).value).toBe(0);
    expect(ok('').value).toBe('');
    expect(ok(null).value).toBe(null);
    expect(ok(false).value).toBe(false);
  });

  const inputs: readonly [string, unknown][] = [
    ['"text"', 'text'],
    ['undefined', undefined],
    ['null', null],
    ['0', 0],
    ['new Error("x")', new Error('x')],
    ['a Tagged failure instance', new TaggedFailure('t')],
  ];
  for (const [label, input] of inputs) {
    it(`[B-Result-coreother04-02] err accepts any value unchanged: ${label}`, () => {
      expect(Object.is(err(input).error, input)).toBe(true);
    });
  }

  it('[B-Result-coreother04-02] nested results are not flattened', () => {
    expect(ok(ok(1))).toEqual({ kind: 'ok', value: { kind: 'ok', value: 1 } });
    expect(ok(err('e')).value).toEqual({ kind: 'failure', error: 'e' });
  });

  it('[B-Result-coreother04-03] JSON form is exactly the two fields', () => {
    expect(JSON.stringify(ok(1))).toBe('{"kind":"ok","value":1}');
    expect(JSON.stringify(err('boom'))).toBe('{"kind":"failure","error":"boom"}');
  });

  it('[B-Result-coreother04-03] inspect form shows only the two fields', () => {
    expect(inspect(ok(1))).toBe(inspect({ kind: 'ok', value: 1 }));
    expect(inspect(err('boom'))).toBe(inspect({ kind: 'failure', error: 'boom' }));
  });

  it('[B-Result-coreother04-03] no hidden machinery on a Result', () => {
    const r = ok(1);
    expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
    expect('toJSON' in r).toBe(false);
    expect(Reflect.get(r, 'toString')).toBe(Reflect.get(Object.prototype, 'toString'));
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    expect(String(r)).toBe('[object Object]');
    expect(Reflect.ownKeys(r)).toEqual(['kind', 'value']);
    expect(Object.getOwnPropertySymbols(r)).toEqual([]);
  });

  it('[B-Result-coreother04-03] equality is deep and structural', () => {
    expect(isDeepStrictEqual(ok(1), ok(1))).toBe(true);
    expect(isDeepStrictEqual(ok(1), { kind: 'ok', value: 1 })).toBe(true);
    expect(isDeepStrictEqual(ok(1), ok(2))).toBe(false);
    expect(isDeepStrictEqual(ok(1), err(1))).toBe(false);
    expect(isDeepStrictEqual(ok(1), ok('1'))).toBe(false);
  });

  it('[B-Result-coreother04-03] two results are distinct objects even when equal', () => {
    expect(ok(1)).not.toBe(ok(1));
    const r = ok(1);
    expect(r.value).toBe(1);
    expect(r.value).toBe(1);
    expect(r.kind).toBe('ok');
  });

  it('[B-Result-coreother04-03] an Error inside err is printed as that Error, not wrapped', () => {
    const boom = new Error('bad');
    expect(JSON.stringify(err(boom))).toBe('{"kind":"failure","error":{}}');
    expect(inspect(err(boom))).toContain('bad');
  });

  it('[B-Result-coreother04-01] the builders make only the two typed kinds', () => {
    const built = [ok(1), err('e')];
    expect(built.map((r) => r.kind)).toEqual(['ok', 'failure']);
    for (const r of built) {
      expect(Object.keys(r).filter((key) => ['defect', 'reason', 'errors'].includes(key))).toEqual(
        [],
      );
    }
  });

  it('[types:DL-62] the Result type has exactly four kinds read by kind', () => {
    expect(readKinds(ok(1))).toBe('ok:1');
    expect(readKinds(err('x'))).toBe('failure:x:0');
    expect(readKinds(defect)).toBe('defect:1:0');
    expect(readKinds(aborted)).toBe('aborted:x:1');
    // @ts-expect-error the old flag form is not a Result
    const flag: Result<number, string> = { ok: true, value: 1 };
    expect(flag).toEqual({ ok: true, value: 1 });
  });
});
