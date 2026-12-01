/*
Feature: core/named-error
  As an application author
  I want typed failures to be real Errors with a literal tag and read-only fields
  So that they can be thrown, logged, matched by tag and sent over the wire

  Governing rules: S-core-18, S-core-19, S-core-20, S-core-21; D-24 (wire form), D-29 (failures only),
  D-35 (no metadata), D-61 (stack captured), D-03 (TimeoutLimitError is typed), DL-123 (the factory is named NamedError;
  TimeoutLimitError keeps its name until T-1521).
  Fixtures used below:
    class NotFound extends NamedError('NotFound')<{ resource: string }> {}
    class Denied   extends NamedError('Denied')<{ resource: string }> {}
    class Boom     extends NamedError('Boom') {}
    class Described extends NamedError('Described')<{ message: string; code: number }> {}

  @B-Data-coreother02-01 @upstream:Data.test.ts:218
  Scenario: a tagged failure is an Error with its tag and fields
    When I build new NotFound({ resource: "/users" })
    Then it is an instance of Error and of NotFound
    And its name is "NotFound" and it has no _tag property
    And its resource is "/users"

  @B-Data-coreother02-01 @B-Data-coreother02-02
  Scenario: the message defaults to the tag
    When I build new NotFound({ resource: "/users" })
    Then its message is "NotFound"

  @B-Data-coreother02-02 @upstream:Data.test.ts:242
  Scenario: a message field becomes the Error message
    When I build new Described({ message: "gone", code: 404 })
    Then its message is "gone" and its code is 404
    And String(error) starts with "Described: gone"

  @B-Data-coreother02-02 @D-61 @Q-B-coreother02-04
  Scenario: the stack is captured at construction
    When I build new NotFound({ resource: "/a" })
    Then its stack is a non-empty string
    And the first line of the stack starts with "NotFound"
    And a stack line mentions the file that constructed it

  @B-Data-coreother02-02 @upstream:Data.test.ts:226
  Scenario: a class without fields is constructed with no argument
    When I build new Boom()
    Then it is an instance of Error with name "Boom" and message "Boom"
    And its own enumerable keys are empty

  @B-Data-coreother02-04
  Scenario: two tag factories make distinct base classes
    Given the calls NamedError("A") twice
    Then the two returned constructors are different objects
    And a class extending one is not an instance of the class extending the other

  @B-Data-coreother02-04 @upstream:Data.test.ts:255
  Scenario: equal fields with different tags are told apart
    Given a = new NotFound({ resource: "x" }) and b = new Denied({ resource: "x" })
    Then a.name differs from b.name
    And a instanceof NotFound is true and a instanceof Denied is false
    And b instanceof NotFound is false

  @B-Data-coreother02-04
  Scenario: there is no built-in structural equality
    Given two instances new NotFound({ resource: "x" }) built separately
    Then they are not the same object
    And the comparison by name and resource is true
    And no "equals" or "hash" method exists on either

  @B-Data-coreother02-04 @D-29 @D-35
  Scenario: no policy metadata on a failure
    Given new NotFound({ resource: "x" })
    Then it has no own or inherited property named "kind", "exitCode", "level" or "retryable"

  @B-Data-coreother02-06 @S-core-19 @upstream:Data.test.ts:48
  Scenario: only own enumerable keys are copied, strings and symbols alike
    Given the symbol marker and a fields object { resource: "r", extra: 3, [marker]: "m" }
    And a non-enumerable property "hidden" = 1 added with defineProperty
    When I build a NotFound from that object
    Then error.resource is "r", error.extra is 3 and error[marker] is "m"
    And "hidden" is not an own property of the error
    And Object.keys(error) equals ["resource", "extra"]
    And Reflect.ownKeys(error) contains marker

  @B-Data-coreother02-06 @S-core-19 @upstream:Data.test.ts:60
  Scenario: an own __proto__ key is data
    Given a fields object parsed from the text '{"resource":"r","__proto__":{"polluted":true}}'
    When I build a NotFound from it
    Then Object.getPrototypeOf(error) is NotFound.prototype
    And the own property descriptor "__proto__" holds the parsed inner object as its value
    And error.polluted is undefined
    And Object.prototype.polluted is undefined

  @B-Data-coreother02-06
  Scenario: the same safety applies when the key is made with defineProperty
    Given a fields object whose own enumerable "__proto__" is defined with Object.defineProperty and value { x: 1 }
    When I build a Boom-like class instance from it
    Then the prototype is unchanged and the own "__proto__" data property exists

  @B-Data-coreother02-06
  Scenario: inherited keys of the fields object are ignored
    Given a fields object created from a prototype that holds "inherited" = 1 and an own "resource" = "r"
    When I build a NotFound from it
    Then error.inherited is undefined and error.resource is "r"

  @B-Data-coreother02-06
  Scenario: the fields object is neither retained nor mutated
    Given a fields object f = { resource: "r" }
    When I build an error from f and afterwards set f.resource = "changed"
    Then error.resource is still "r"
    And f has no new keys and was not frozen

  @B-Data-coreother02-01 @S-core-18
  Scenario: fields are read-only at run time
    Given error = new NotFound({ resource: "r" }) in strict mode code
    When I assign error.resource = "z"
    Then a TypeError is thrown and error.resource is still "r"
    And assigning error.name throws a TypeError as well

  @B-Data-coreother02-01 @core-A12
  Scenario: name is non-enumerable prototype data
    Given error = new NotFound({ resource: "r" })
    Then Object.keys(error) is ["resource"]
    And "name" and "_tag" are not own properties of error
    And the descriptor of "name" on NotFound.prototype (or its NamedError base) is a non-enumerable data property

  @B-Data-coreother02-05 @D-24 @S-core-20 @upstream:Data.test.ts:273
  Scenario: wire form is tag plus fields
    Given error = new NotFound({ resource: "/users" })
    When I call JSON.stringify(error)
    Then the parsed text deep-equals { name: "NotFound", resource: "/users" }
    And the text contains no "stack" and no "message"
    # Re-based: the ledger row says message is always present; D-24 says only when declared.

  @B-Data-coreother02-05 @D-24
  Scenario: message appears on the wire only when it is a declared field
    Given error = new Described({ message: "gone", code: 404 })
    Then JSON.parse(JSON.stringify(error)) deep-equals { name: "Described", message: "gone", code: 404 }
    And for a class without a message field the wire form has no "message" key although error.message is the tag

  @B-Data-coreother02-05 @D-24
  Scenario: cause appears on the wire only when it is a declared field
    Given class Wrapped extends NamedError('Wrapped')<{ cause: string }> {} and Boom
    Then the wire form of new Wrapped({ cause: "c" }) deep-equals { name: "Wrapped", cause: "c" }
    And the wire form of new Boom() deep-equals { name: "Boom" }

  @B-Data-coreother02-05 @upstream:Data.test.ts:280
  Scenario: toJSON returns the same object that JSON.stringify prints
    Given error = new NotFound({ resource: "x" })
    Then error.toJSON() deep-equals { name: "NotFound", resource: "x" }
    And toJSON is a method on the prototype, not an own property

  @B-Data-coreother02-05 @D-24
  Scenario: a failure can be rebuilt from its wire form
    Given the parsed wire object { name: "NotFound", resource: "/users" }
    When a hand-written validator strips "name" and calls new NotFound with the rest
    Then the rebuilt error has the same name and resource as the original

  @B-Data-coreother02-05 @D-24
  Scenario: wire form from a failure with a symbol field
    Given a failure built from { resource: "r", [marker]: "m" }
    Then JSON.stringify drops the symbol key and keeps name and resource

  @B-Effect-coreconc01-52 @D-03 @Q-C08-01 @upstream:Effect.test.ts:2419
  Scenario: TimeoutLimitError names its duration
    When I build new TimeoutLimitError({ ms: 1500 })
    Then it is an instance of Error
    And its name is "TimeoutLimitError" and its ms is 1500
    And its message contains "1500 ms" (for example "timed out after 1500 ms")

  @B-Effect-coreconc01-52 @D-03 @D-24
  Scenario: TimeoutLimitError wire form
    Given t = new TimeoutLimitError({ ms: 1500 })
    Then t.toJSON() deep-equals { name: "TimeoutLimitError", ms: 1500 }
    And JSON.stringify(t) is '{"name":"TimeoutLimitError","ms":1500}'

  @B-Effect-coreconc01-52 @D-03
  Scenario: TimeoutLimitError is recognised by tag and by class
    Given t = new TimeoutLimitError({ ms: 10 })
    Then t instanceof TimeoutLimitError is true and t instanceof Error is true
    And t has a non-empty stack that starts with "TimeoutLimitError"
    And t.ms is read-only (assignment throws a TypeError in strict code)

  @B-Effect-coreconc01-52 @D-03
  Scenario Outline: TimeoutLimitError message follows the configured duration
    When I build new TimeoutLimitError({ ms: <ms> })
    Then its message contains "<text>"

    Examples:
      | ms  | text   |
      | 0   | 0 ms   |
      | 1   | 1 ms   |
      | 250 | 250 ms |

  @DL-58 @PC-118 @DV-35
  Scenario: a tagged failure has no _tag property
    Given error = new NotFound({ resource: "r" })
    Then "_tag" is not a property of error, of NotFound.prototype or of its NamedError base
    And the discriminant is read from error.name only

  @DL-58 @PC-118
  Scenario: the name cannot be reassigned
    Given error = new NotFound({ resource: "r" })
    When I assign error.name = "other" in strict mode code
    Then a TypeError is thrown and error.name is still "NotFound"

  @DL-58 @DV-35
  Scenario: a fields object that declares name cannot construct
    Given class Bad extends NamedError('Bad')<{ name: string }> {}
    Then new Bad({ name: "x" }) is a compile error (the constructor argument has the type never)
    And the same holds for a fields type whose name is optional

  @DL-58 @PC-118
  Scenario: a name key forced in through a cast does not replace the tag
    Given a fields object { resource: "r", name: "forged" } passed through a type cast
    When I build a NotFound from it
    Then error.name is still "NotFound"
    And Object.keys(error) equals ["resource"]
    And the wire form deep-equals { name: "NotFound", resource: "r" }

  @DL-58
  Scenario: a message given with the name stays the message
    Given class Described is built with { message: "gone", code: 404 }
    Then error.name is "Described" and error.message is "gone"

  @DL-123
  Scenario: the factory is exported as NamedError and the old name is gone
    When I read the runtime exports of the core package
    Then NamedError is a function
    And there is no export called Tagged
    And there is no export called TaggedError or TaggedConstructor

  @DL-123
  Scenario: the factory called with a name returns a constructor whose instances carry that name
    Given class Gone extends NamedError('Gone')<{ id: string }> {}
    When I build new Gone({ id: "7" })
    Then its name is "Gone" and its id is "7"
    And its wire form deep-equals { name: "Gone", id: "7" }

  @DL-123
  Scenario: the instance type is NamedError of the tag
    Given class Gone extends NamedError('Gone') {}
    Then a value of type NamedError<'Gone'> accepts new Gone()
    And its name has the literal type 'Gone'

  @DL-123
  Scenario: the duration failure keeps its current name in this change
    Then TimeoutLimitError is still exported from the core package with the name "TimeoutLimitError"
    And no export called TimeoutError exists yet (the rename is T-1521)

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';

import { NamedError, TimeoutLimitError } from '../src/named-error.ts';

type Resource = { readonly resource: string };
type Loose = { x?: unknown };

function isResourceFields(value: unknown): value is Resource {
  return (
    typeof value === 'object' &&
    value !== null &&
    'resource' in value &&
    typeof value.resource === 'string'
  );
}

function findDescriptor(target: object, key: string): PropertyDescriptor | undefined {
  let current: object | null = target;
  while (current !== null) {
    const found = Object.getOwnPropertyDescriptor(current, key);
    if (found !== undefined) return found;
    current = Object.getPrototypeOf(current) as object | null;
  }
  return undefined;
}

function sameTagAndResource(
  x: Resource & { name: string },
  y: Resource & { name: string },
): boolean {
  return x.name === y.name && x.resource === y.resource;
}

function parseWire(text: string): unknown {
  return JSON.parse(text);
}

describe('core/named-error', () => {
  it('[B-Data-coreother02-01] a tagged failure is an Error with its tag and fields', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: '/users' });
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(NotFound);
    expect(error.name).toBe('NotFound');
    expect(Reflect.has(error, '_tag')).toBe(false);
    expect(error.resource).toBe('/users');
  });

  it('[B-Data-coreother02-01] the message defaults to the tag', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    expect(new NotFound({ resource: '/users' }).message).toBe('NotFound');
  });

  it('[B-Data-coreother02-02] a message field becomes the Error message', () => {
    class Described extends NamedError('Described')<{
      message: string;
      code: number;
    }> {}
    const error = new Described({ message: 'gone', code: 404 });
    expect(error.message).toBe('gone');
    expect(error.code).toBe(404);
    expect(Error.prototype.toString.call(error).startsWith('Described: gone')).toBe(true);
  });

  it('[B-Data-coreother02-02] the stack is captured at construction', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const { stack } = new NotFound({ resource: '/a' });
    expect(typeof stack).toBe('string');
    expect(stack?.length).toBeGreaterThan(0);
    expect(stack?.split('\n')[0]?.startsWith('NotFound')).toBe(true);
    expect(stack).toContain('named-error.spec');
  });

  it('[B-Data-coreother02-02] a class without fields is constructed with no argument', () => {
    class Boom extends NamedError('Boom') {}
    const error = new Boom();
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('Boom');
    expect(error.message).toBe('Boom');
    expect(Object.keys(error)).toEqual([]);
  });

  it('[B-Data-coreother02-04] two tag factories make distinct base classes', () => {
    const first = NamedError('A');
    const second = NamedError('A');
    expect(first).not.toBe(second);
    class One extends first {}
    class Two extends second {}
    expect(new One()).not.toBeInstanceOf(Two);
    expect(new Two()).not.toBeInstanceOf(One);
  });

  it('[B-Data-coreother02-04] equal fields with different tags are told apart', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    class Denied extends NamedError('Denied')<Resource> {}
    const a = new NotFound({ resource: 'orders/42' });
    const b = new Denied({ resource: 'orders/42' });
    expect(a.name).not.toBe(b.name);
    expect(a instanceof NotFound).toBe(true);
    expect(a instanceof Denied).toBe(false);
    expect(b instanceof NotFound).toBe(false);
  });

  it('[B-Data-coreother02-04] there is no built-in structural equality', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const a = new NotFound({ resource: 'orders/42' });
    const b = new NotFound({ resource: 'orders/42' });
    expect(a).not.toBe(b);
    expect(sameTagAndResource(a, b)).toBe(true);
    for (const target of [a, b]) {
      expect(Reflect.has(target, 'equals')).toBe(false);
      expect(Reflect.has(target, 'hash')).toBe(false);
    }
  });

  it('[B-Data-coreother02-04] no policy metadata on a failure', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'orders/42' });
    for (const key of ['kind', 'exitCode', 'level', 'retryable']) {
      expect(Reflect.has(error, key)).toBe(false);
    }
  });

  it('[B-Data-coreother02-06] only own enumerable keys are copied, strings and symbols alike', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const marker = Symbol('marker');
    const fields = { resource: 'r', extra: 3, [marker]: 'm' };
    Object.defineProperty(fields, 'hidden', { value: 1, enumerable: false });
    const error = new NotFound(fields);
    expect(error.resource).toBe('r');
    expect(Reflect.get(error, 'extra')).toBe(3);
    expect(Reflect.get(error, marker)).toBe('m');
    expect(Object.hasOwn(error, 'hidden')).toBe(false);
    expect(Object.keys(error)).toEqual(['resource', 'extra']);
    expect(Reflect.ownKeys(error)).toContain(marker);
  });

  it('[B-Data-coreother02-06] an own __proto__ key is data', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const parsed = parseWire('{"resource":"r","__proto__":{"polluted":true}}');
    if (!isResourceFields(parsed)) throw new Error('fixture is not a fields object');
    const error = new NotFound(parsed);
    expect(Object.getPrototypeOf(error)).toBe(NotFound.prototype);
    expect(Object.getOwnPropertyDescriptor(error, '__proto__')?.value).toEqual({
      polluted: true,
    });
    expect(Reflect.get(error, 'polluted')).toBeUndefined();
    expect(Reflect.get(Object.prototype, 'polluted')).toBeUndefined();
  });

  it('[B-Data-coreother02-06] the same safety applies when the key is made with defineProperty', () => {
    class Loosely extends NamedError('Loosely')<Loose> {}
    const fields: Loose = {};
    Object.defineProperty(fields, '__proto__', {
      value: { x: 1 },
      enumerable: true,
      configurable: true,
      writable: true,
    });
    const error = new Loosely(fields);
    expect(Object.getPrototypeOf(error)).toBe(Loosely.prototype);
    expect(Object.getOwnPropertyDescriptor(error, '__proto__')?.value).toEqual({
      x: 1,
    });
  });

  it('[B-Data-coreother02-06] inherited keys of the fields object are ignored', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const fields = { resource: 'r' };
    Object.setPrototypeOf(fields, { inherited: 1 });
    const error = new NotFound(fields);
    expect(Reflect.get(error, 'inherited')).toBeUndefined();
    expect(error.resource).toBe('r');
  });

  it('[B-Data-coreother02-06] the fields object is neither retained nor mutated', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const f = { resource: 'r' };
    const error = new NotFound(f);
    f.resource = 'changed';
    expect(error.resource).toBe('r');
    expect(Object.keys(f)).toEqual(['resource']);
    expect(Object.isFrozen(f)).toBe(false);
  });

  it('[B-Data-coreother02-01] fields are read-only at run time', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    // Object.assign assigns with strict semantics: a refused write throws a TypeError.
    expect(() => Object.assign(error, { resource: 'z' })).toThrow(TypeError);
    expect(error.resource).toBe('r');
    expect(() => Object.assign(error, { name: 'other' })).toThrow(TypeError);
  });

  it('[B-Data-coreother02-01] name is non-enumerable prototype data', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    expect(Object.keys(error)).toEqual(['resource']);
    expect(Object.hasOwn(error, 'name')).toBe(false);
    expect(Object.hasOwn(error, '_tag')).toBe(false);
    const descriptor = findDescriptor(NotFound.prototype, 'name');
    expect(descriptor?.enumerable).toBe(false);
    expect(descriptor !== undefined && 'value' in descriptor).toBe(true);
    expect(descriptor?.value).toBe('NotFound');
  });

  it('[B-Data-coreother02-05] wire form is tag plus fields', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const text = JSON.stringify(new NotFound({ resource: '/users' }));
    expect(parseWire(text)).toEqual({ name: 'NotFound', resource: '/users' });
    expect(text).not.toContain('stack');
    expect(text).not.toContain('message');
  });

  it('[B-Data-coreother02-05] message appears on the wire only when it is a declared field', () => {
    class Described extends NamedError('Described')<{
      message: string;
      code: number;
    }> {}
    class Boom extends NamedError('Boom') {}
    const described = new Described({ message: 'gone', code: 404 });
    expect(parseWire(JSON.stringify(described))).toEqual({
      name: 'Described',
      message: 'gone',
      code: 404,
    });
    const boom = new Boom();
    expect(boom.message).toBe('Boom');
    const boomWire = parseWire(JSON.stringify(boom));
    expect(typeof boomWire === 'object' && boomWire !== null && 'message' in boomWire).toBe(false);
  });

  it('[B-Data-coreother02-05] cause appears on the wire only when it is a declared field', () => {
    class Wrapped extends NamedError('Wrapped')<{ cause: string }> {}
    class Boom extends NamedError('Boom') {}
    expect(parseWire(JSON.stringify(new Wrapped({ cause: 'c' })))).toEqual({
      name: 'Wrapped',
      cause: 'c',
    });
    expect(parseWire(JSON.stringify(new Boom()))).toEqual({ name: 'Boom' });
  });

  it('[B-Data-coreother02-05] toJSON returns the same object that JSON.stringify prints', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'x' });
    expect(error.toJSON()).toEqual({ name: 'NotFound', resource: 'x' });
    expect(Object.hasOwn(error, 'toJSON')).toBe(false);
    expect(typeof error.toJSON).toBe('function');
  });

  it('[B-Data-coreother02-05] a failure can be rebuilt from its wire form', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const original = new NotFound({ resource: '/users' });
    const wire = parseWire(JSON.stringify(original));
    if (!isResourceFields(wire)) throw new Error('wire form lost its fields');
    // The hand-written validator drops the name and passes the remaining fields on.
    const rebuilt = new NotFound({ resource: wire.resource });
    expect(rebuilt.name).toBe(original.name);
    expect(rebuilt.resource).toBe(original.resource);
  });

  it('[B-Data-coreother02-05] wire form from a failure with a symbol field', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const marker = Symbol('marker');
    const fields = { resource: 'r', [marker]: 'm' };
    const error = new NotFound(fields);
    expect(parseWire(JSON.stringify(error))).toEqual({
      name: 'NotFound',
      resource: 'r',
    });
  });

  it('[B-Effect-coreconc01-52] TimeoutLimitError names its duration', () => {
    const timeout = new TimeoutLimitError({ ms: 1500 });
    expect(timeout).toBeInstanceOf(Error);
    expect(timeout.name).toBe('TimeoutLimitError');
    expect(timeout.ms).toBe(1500);
    expect(timeout.message).toContain('1500 ms');
  });

  it('[B-Effect-coreconc01-52] TimeoutLimitError wire form', () => {
    const timeout = new TimeoutLimitError({ ms: 1500 });
    expect(timeout.toJSON()).toEqual({ name: 'TimeoutLimitError', ms: 1500 });
    expect(JSON.stringify(timeout)).toBe('{"name":"TimeoutLimitError","ms":1500}');
  });

  it('[B-Effect-coreconc01-52] TimeoutLimitError is recognised by tag and by class', () => {
    const timeout = new TimeoutLimitError({ ms: 10 });
    expect(timeout instanceof TimeoutLimitError).toBe(true);
    expect(timeout instanceof Error).toBe(true);
    expect(timeout.stack?.startsWith('TimeoutLimitError')).toBe(true);
    expect(() => Object.assign(timeout, { ms: 11 })).toThrow(TypeError);
  });

  for (const [ms, text] of [
    [0, '0 ms'],
    [1, '1 ms'],
    [250, '250 ms'],
  ] as const) {
    it(`[B-Effect-coreconc01-52] TimeoutLimitError message follows the configured duration (${String(ms)})`, () => {
      expect(new TimeoutLimitError({ ms }).message).toContain(text);
    });
  }

  it('[DL-58] a tagged failure has no _tag property', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    expect(Reflect.has(error, '_tag')).toBe(false);
    expect(Reflect.has(NotFound.prototype, '_tag')).toBe(false);
    expect(Reflect.has(new TimeoutLimitError({ ms: 1 }), '_tag')).toBe(false);
    expect(error.name).toBe('NotFound');
  });

  it('[DL-58] the name cannot be reassigned', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const error = new NotFound({ resource: 'r' });
    expect(() => Object.assign(error, { name: 'other' })).toThrow(TypeError);
    expect(error.name).toBe('NotFound');
  });

  it('[DL-58] a fields object that declares name cannot construct', () => {
    class Bad extends NamedError('Bad')<{ readonly name: string }> {}
    class MaybeBad extends NamedError('MaybeBad')<{ readonly name?: string }> {}
    // @ts-expect-error the constructor argument has the type never
    const attempt = () => new Bad({ name: 'x' });
    // @ts-expect-error an optional name is rejected as well
    const maybe = () => new MaybeBad({});
    expect(typeof attempt).toBe('function');
    expect(typeof maybe).toBe('function');
  });

  it('[DL-58] a name key forced in through a cast does not replace the tag', () => {
    class NotFound extends NamedError('NotFound')<Resource> {}
    const forged: Resource = Object.assign({ resource: 'r' }, { name: 'forged' });
    const error = new NotFound(forged);
    expect(error.name).toBe('NotFound');
    expect(Object.keys(error)).toEqual(['resource']);
    expect(parseWire(JSON.stringify(error))).toEqual({
      name: 'NotFound',
      resource: 'r',
    });
  });

  it('[DL-58] a message given with the name stays the message', () => {
    class Described extends NamedError('Described')<{
      message: string;
      code: number;
    }> {}
    const error = new Described({ message: 'gone', code: 404 });
    expect(error.name).toBe('Described');
    expect(error.message).toBe('gone');
  });

  it('[DL-123] the factory is exported as NamedError and the old name is gone', async () => {
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).toContain('NamedError');
    expect(typeof NamedError).toBe('function');
    expect(exported).not.toContain('Tagged');
    expect(exported).not.toContain('TaggedError');
    expect(exported).not.toContain('TaggedConstructor');
  });

  it('[DL-123] the factory called with a name returns a constructor whose instances carry that name', () => {
    class Gone extends NamedError('Gone')<{ id: string }> {}
    const error = new Gone({ id: '7' });
    expect(error.name).toBe('Gone');
    expect(error.id).toBe('7');
    expect(error.toJSON()).toEqual({ name: 'Gone', id: '7' });
  });

  it('[DL-123] the instance type is NamedError of the tag', () => {
    class Gone extends NamedError('Gone') {}
    const typed: NamedError<'Gone'> = new Gone();
    const literal: 'Gone' = typed.name;
    expect(literal).toBe('Gone');
  });

  it('[DL-123] the duration failure keeps its current name in this change', async () => {
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).toContain('TimeoutLimitError');
    expect(exported).not.toContain('TimeoutError');
    expect(new TimeoutLimitError({ ms: 1 }).name).toBe('TimeoutLimitError');
  });
});
