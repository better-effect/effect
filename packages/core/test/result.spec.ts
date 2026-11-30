/*
Feature: core/result
  As an application author
  I want a Result to be a plain two-field object
  So that typed failures travel as ordinary data and can be printed, serialised and compared without surprises

  Governing rules: S-core-10, DL-07 (defects and aborts never appear inside a Result).
  Imports under test: ok, err, Result, Ok, Err from the core package.

  @B-Result-coreother04-01 @upstream:Result.test.ts:19 @upstream:Result.test.ts:25
  Scenario: ok builds the success branch
    Given the value 42
    When I call ok(42)
    Then the result deep-equals { ok: true, value: 42 }
    And its own keys are exactly ["ok", "value"]

  @B-Result-coreother04-01 @upstream:Result.test.ts:31
  Scenario: err builds the failure branch
    Given the string "e"
    When I call err("e")
    Then the result deep-equals { ok: false, error: "e" }
    And its own keys are exactly ["ok", "error"]

  @B-Result-coreother04-01
  Scenario: value and error are held by reference
    Given an object payload = { id: 7 } and an Error instance boom
    When I build ok(payload) and err(boom)
    Then ok(payload).value is the very same object as payload (Object.is)
    And err(boom).error is the very same object as boom

  @B-Result-coreother04-01
  Scenario: testing the ok flag narrows the branch at compile time
    Given a variable r of type Result<number, string>
    When the code reads r.value inside "if (r.ok)" and r.error inside the else branch
    Then both reads compile with types number and string
    And reading r.value outside the narrowing is a type error
    # the spec checks this with assignment-style type assertions

  @B-Result-coreother04-02 @upstream:Result.test.ts:72 @upstream:Result.test.ts:76
  Scenario: ok(undefined) is the empty success
    When I call ok(undefined)
    Then the result deep-strict-equals { ok: true, value: undefined }
    And "value" is an own key of the result

  @B-Result-coreother04-02 @upstream:Result.test.ts:82
  Scenario: err(undefined) is the empty failure
    When I call err(undefined)
    Then the result deep-strict-equals { ok: false, error: undefined }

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
    Then the result deep-equals { ok: true, value: { ok: true, value: 1 } }
    And when I call ok(err("e")) the value is { ok: false, error: "e" }

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Exit.test.ts:6 @upstream:Result.test.ts:109
  Scenario: JSON form is exactly the two fields
    When I serialise ok(1) and err("boom") with JSON.stringify
    Then the texts are '{"ok":true,"value":1}' and '{"ok":false,"error":"boom"}'

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Exit.test.ts:18 @upstream:Result.test.ts:114
  Scenario: inspect form shows only the two fields
    When I print ok(1) and err("boom") with node:util inspect
    Then the output of ok(1) equals the inspect output of the literal { ok: true, value: 1 }
    And the output of err("boom") equals the inspect output of the literal { ok: false, error: "boom" }

  @B-Result-coreother04-03 @B-Exit-coreconc02-01 @upstream:Result.test.ts:119
  Scenario: no hidden machinery on a Result
    Given r = ok(1)
    Then Object.getPrototypeOf(r) is Object.prototype
    And r has no "toJSON" property, own or inherited
    And r.toString is the default Object.prototype.toString and String(r) is "[object Object]"
    And Reflect.ownKeys(r) is exactly ["ok", "value"]
    And no Symbol-keyed property exists on r

  @B-Result-coreother04-03 @upstream:Result.test.ts:132 @upstream:Result.test.ts:138
  Scenario: equality is deep and structural
    Then isDeepStrictEqual(ok(1), ok(1)) is true
    And isDeepStrictEqual(ok(1), { ok: true, value: 1 }) is true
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
    Then the text is '{"ok":false,"error":{}}' (an Error has no enumerable fields)
    And util.inspect(err(boom)) contains the message "bad"
    # shows the Result adds no rendering of its own around the payload

  @B-Result-coreother04-01 @DL-07
  Scenario: a Result never carries a defect or an abort
    Given an op that throws the value "boom" and an op whose signal aborts
    Then neither is expressible as ok(...) or err(...) of the library
    And the Result type has exactly two branches, "ok: true" and "ok: false"
    # runtime half lives in the run and outcome units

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
  if (r.ok) {
    const v: number = r.value;
    return v;
  }
  const e: string = r.error;
  // @ts-expect-error value is not readable outside the narrowing
  const outside: unknown = r.value;
  expect(outside).toBeUndefined();
  return e;
}

describe('core/result', () => {
  it('[B-Result-coreother04-01] ok builds the success branch', () => {
    const r = ok(42);
    expect(r).toEqual({ ok: true, value: 42 });
    expect(Object.keys(r)).toEqual(['ok', 'value']);
  });

  it('[B-Result-coreother04-01] err builds the failure branch', () => {
    const r = err('e');
    expect(r).toEqual({ ok: false, error: 'e' });
    expect(Object.keys(r)).toEqual(['ok', 'error']);
  });

  it('[B-Result-coreother04-01] value and error are held by reference', () => {
    const payload = { id: 7 };
    const boom = new Error('boom');
    expect(Object.is(ok(payload).value, payload)).toBe(true);
    expect(Object.is(err(boom).error, boom)).toBe(true);
  });

  it('[types:B-Result-coreother04-01] testing the ok flag narrows the branch at compile time', () => {
    expect(readBranches(ok(1))).toBe(1);
    expect(readBranches(err('x'))).toBe('x');
  });

  it('[B-Result-coreother04-02] ok(undefined) is the empty success', () => {
    const r = ok(undefined);
    expect(isDeepStrictEqual(r, { ok: true, value: undefined })).toBe(true);
    expect(Object.keys(r)).toContain('value');
  });

  it('[B-Result-coreother04-02] err(undefined) is the empty failure', () => {
    expect(isDeepStrictEqual(err(undefined), { ok: false, error: undefined })).toBe(true);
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
    expect(ok(ok(1))).toEqual({ ok: true, value: { ok: true, value: 1 } });
    expect(ok(err('e')).value).toEqual({ ok: false, error: 'e' });
  });

  it('[B-Result-coreother04-03] JSON form is exactly the two fields', () => {
    expect(JSON.stringify(ok(1))).toBe('{"ok":true,"value":1}');
    expect(JSON.stringify(err('boom'))).toBe('{"ok":false,"error":"boom"}');
  });

  it('[B-Result-coreother04-03] inspect form shows only the two fields', () => {
    expect(inspect(ok(1))).toBe(inspect({ ok: true, value: 1 }));
    expect(inspect(err('boom'))).toBe(inspect({ ok: false, error: 'boom' }));
  });

  it('[B-Result-coreother04-03] no hidden machinery on a Result', () => {
    const r = ok(1);
    expect(Object.getPrototypeOf(r)).toBe(Object.prototype);
    expect('toJSON' in r).toBe(false);
    expect(Reflect.get(r, 'toString')).toBe(Reflect.get(Object.prototype, 'toString'));
    // eslint-disable-next-line @typescript-eslint/no-base-to-string
    expect(String(r)).toBe('[object Object]');
    expect(Reflect.ownKeys(r)).toEqual(['ok', 'value']);
    expect(Object.getOwnPropertySymbols(r)).toEqual([]);
  });

  it('[B-Result-coreother04-03] equality is deep and structural', () => {
    expect(isDeepStrictEqual(ok(1), ok(1))).toBe(true);
    expect(isDeepStrictEqual(ok(1), { ok: true, value: 1 })).toBe(true);
    expect(isDeepStrictEqual(ok(1), ok(2))).toBe(false);
    expect(isDeepStrictEqual(ok(1), err(1))).toBe(false);
    expect(isDeepStrictEqual(ok(1), ok('1'))).toBe(false);
  });

  it('[B-Result-coreother04-03] two results are distinct objects even when equal', () => {
    expect(ok(1)).not.toBe(ok(1));
    const r = ok(1);
    expect(r.value).toBe(1);
    expect(r.value).toBe(1);
    expect(r.ok).toBe(true);
  });

  it('[B-Result-coreother04-03] an Error inside err is printed as that Error, not wrapped', () => {
    const boom = new Error('bad');
    expect(JSON.stringify(err(boom))).toBe('{"ok":false,"error":{}}');
    expect(inspect(err(boom))).toContain('bad');
  });

  it('[B-Result-coreother04-01] a Result never carries a defect or an abort', () => {
    expect([ok(1).ok, err('e').ok]).toEqual([true, false]);
  });
});
