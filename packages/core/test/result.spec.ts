/*
Feature: core/result
  As an application author
  I want one plain Result type told apart by its `kind` field
  So that typed failures travel as ordinary data and can be printed, serialised and compared without surprises

  Governing rules: S-core-10, DL-62 (one result type with four kinds: ok, failure, defect, aborted; the two-shape `ok: true | false` result is gone), DL-46 (lost endings are the field `errors`).
  `ok` and `err` build only the two typed kinds; the defect and aborted kinds are produced by `run` and `settle` (runtime half in the run and outcome units).
  Imports under test: ok, err, Result, Ok, Err from the core package.

  @B-Result-coreother04-01 @upstream:Result.test.ts:19 @upstream:Result.test.ts:25
  Scenario: ok builds the success branch
    Given the value 42
    When I call ok(42)
    Then the result deep-equals { kind: 'ok', value: 42 }
    And its own keys are exactly ["kind", "value"]

  @B-Result-coreother04-01 @upstream:Result.test.ts:31
  Scenario: err builds the failure branch
    Given the string "e"
    When I call err("e")
    Then the result deep-equals { kind: 'failure', error: "e" }
    And its own keys are exactly ["kind", "error"] (no `errors` key when nothing was lost)

  @B-Result-coreother04-01
  Scenario: value and error are held by reference
    Given an object payload = { id: 7 } and an Error instance boom
    When I build ok(payload) and err(boom)
    Then ok(payload).value is the very same object as payload (Object.is)
    And err(boom).error is the very same object as boom

  @B-Result-coreother04-01
  Scenario: testing the kind narrows the branch at compile time
    Given a variable r of type Result<number, string>
    When the code reads r.value inside "if (r.kind === 'ok')" and r.error inside "if (r.kind === 'failure')"
    Then both reads compile with types number and string
    And reading r.value outside the narrowing is a type error
    # the spec checks this with assignment-style type assertions

  @B-Result-coreother04-02 @upstream:Result.test.ts:72 @upstream:Result.test.ts:76
  Scenario: ok(undefined) is the empty success
    When I call ok(undefined)
    Then the result deep-strict-equals { kind: 'ok', value: undefined }
    And "value" is an own key of the result

  @B-Result-coreother04-02 @upstream:Result.test.ts:82
  Scenario: err(undefined) is the empty failure
    When I call err(undefined)
    Then the result deep-strict-equals { kind: 'failure', error: undefined }

  @B-Result-coreother04-02
  Scenario: there is no separate none or void success
    Then the module exports no helper other than ok and err for building a Result
    And ok(0), ok(""), ok(null) and ok(false) each keep their falsy value in "value"

  @B-Result-coreother04-01 @B-Result-coreother04-02
  Scenario Outline: err accepts any value unchanged
    When I call err(<input>)
    Then the "error" field is identical (Object.is) to <input>

    Examples:
      | input                     |
      | "text"                    |
      | undefined                 |
      | null                      |
      | 0                         |
      | new Error("x")            |
      | a Tagged failure instance |

  @B-Result-coreother04-02
  Scenario: nested results are not flattened
    When I call ok(ok(1))
    Then the result deep-equals { kind: 'ok', value: { kind: 'ok', value: 1 } }
    And when I call ok(err("e")) the value is { kind: 'failure', error: "e" }

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Exit.test.ts:6 @upstream:Result.test.ts:109
  Scenario: JSON form is exactly the two fields
    When I serialise ok(1) and err("boom") with JSON.stringify
    Then the texts are '{"kind":"ok","value":1}' and '{"kind":"failure","error":"boom"}'

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Exit.test.ts:18 @upstream:Result.test.ts:114
  Scenario: inspect form shows only the two fields
    When I print ok(1) and err("boom") with node:util inspect
    Then the output of ok(1) equals the inspect output of the literal { kind: 'ok', value: 1 }
    And the output of err("boom") equals the inspect output of the literal { kind: 'failure', error: "boom" }

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Result.test.ts:119
  Scenario: no hidden machinery on a Result
    Given r = ok(1)
    Then Object.getPrototypeOf(r) is Object.prototype
    And r has no "toJSON" property, own or inherited
    And r.toString is the default Object.prototype.toString and String(r) is "[object Object]"
    And Reflect.ownKeys(r) is exactly ["kind", "value"]
    And no Symbol-keyed property exists on r

  @B-Result-coreother04-03 @upstream:Result.test.ts:132 @upstream:Result.test.ts:138
  Scenario: equality is deep and structural
    Then isDeepStrictEqual(ok(1), ok(1)) is true
    And isDeepStrictEqual(ok(1), { kind: 'ok', value: 1 }) is true
    And isDeepStrictEqual(ok(1), ok(2)) is false
    And isDeepStrictEqual(ok(1), err(1)) is false
    And isDeepStrictEqual(ok(1), ok("1")) is false

  @B-Result-coreother04-03 @upstream:Result.test.ts:143
  Scenario: two results are distinct objects even when equal
    Then ok(1) is not the same object as ok(1)
    And a result built once and read twice keeps the same fields

  @B-Result-coreother04-03 @B-Exit-coreconc02-01
  Scenario: an Error inside err is printed as that Error, not wrapped
    Given boom = new Error("bad")
    When I serialise err(boom) with JSON.stringify
    Then the text is '{"kind":"failure","error":{}}' (an Error has no enumerable fields)
    And util.inspect(err(boom)) contains the message "bad"
    # shows the Result adds no rendering of its own around the payload

  @B-Result-coreother04-01 @DL-62
  Scenario: the builders make only the two typed kinds
    When I build ok(1) and err("e")
    Then their kinds are "ok" and "failure"
    And neither result has a "defect", "reason" or "errors" key
    # the defect and aborted kinds come from run and settle; runtime half lives in the run and outcome units

  @DL-62 @DL-46
  Scenario: the Result type has exactly four kinds read by kind
    Given a variable r of type Result<number, string>
    Then a switch over r.kind with the cases "ok", "failure", "defect" and "aborted" is exhaustive (the default branch has type never)
    And inside "defect" the field defect is unknown, inside "aborted" the field reason is unknown
    And inside "failure", "defect" and "aborted" the field errors has the type readonly unknown[] | undefined
    And the literals { kind: 'defect', defect: 1 } and { kind: 'aborted', reason: 'x', errors: ['e'] } are assignable to Result<number, string>
    And the old flag form { ok: true, value: 1 } is not assignable to Result<number, string>
    # the spec checks this with assignment-style type assertions

Unit tests are generated from this BDD description.
*/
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
