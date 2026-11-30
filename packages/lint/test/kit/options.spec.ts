/*
Feature: Option-object helpers
  As a rule author
  I want one reader for the object literals passed to calls
  So that rules that check options (concurrency, retry, capacity, durations, secrets) agree on what a literal is

  Scenario: last object argument
    Given f(a, { x: 1 }) then lastObjectArgument returns the object
    And f(a, b) or f() returns undefined, and f({ x: 1 }, b) returns undefined

  Scenario: options argument at an index
    Given f(a, { x: 1 }) then optionsArgument(call, 1) is the object
    And f(a) gives 'missing' at index 1
    And an identifier, a call or a spread argument at the index gives 'opaque'

  Scenario: object property by key
    Given { x: 1, 'y': 2, [z]: 3, w } then objectProperty finds x and 'y' by key
    And a bracketed string-literal key is matched by its value, a computed non-literal key is never matched
    And a shorthand property is matched by its name, an absent key gives undefined

  Scenario: opaque key detection (T-1286)
    Given { x: 1, ['s']: 2 }, { ...a } and {} then hasOpaqueKey is false
    And { [k]: 1 }, { [f()]: 1 } and { [1]: 1 } then hasOpaqueKey is true
    And a spread element alone never counts

  Scenario: spread detection
    Given { ...a, x: 1 } then hasSpread is true, and { x: 1 } is false

  Scenario: property key name
    Given identifier and string-literal keys then propertyKeyName returns the name
    And a computed string-literal key reads its value
    And a computed non-string key, a spread element and a non-property give undefined

  Scenario: numeric value
    Given 5, 1_000, -1, -0, 0.5, Infinity, -Infinity and Number.POSITIVE_INFINITY
    Then numericValue returns 5, 1000, -1, -0, 0.5, Infinity, -Infinity, Infinity
    And Infinity is read by syntax, so a shadowed identifier named Infinity still gives Infinity
    And a string literal, an identifier, a template literal and a binary expression give undefined

  Scenario: callee name
    Given f(), obj.method() and obj['method']()
    Then calleeName returns f, method and undefined
    And a call whose callee is itself a call gives undefined

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import {
  calleeName,
  hasOpaqueKey,
  hasSpread,
  lastObjectArgument,
  numericValue,
  objectProperty,
  optionsArgument,
  propertyKeyName,
} from '../../src/kit/options.ts';
import { parse } from '../support/parse.ts';

function expressionOf(code: string): NodeRecord {
  const body = (parse(code).program as unknown as { body: NodeRecord[] }).body;
  const statement = body[0];
  const expression = statement?.['expression'];
  if (typeof expression !== 'object' || expression === null) throw new Error('no expression');
  return expression as NodeRecord;
}

function propertiesOf(object: NodeRecord): readonly NodeRecord[] {
  return object['properties'] as readonly NodeRecord[];
}

function argumentsOf(call: NodeRecord): readonly NodeRecord[] {
  return call['arguments'] as readonly NodeRecord[];
}

describe('lastObjectArgument', () => {
  it('returns the last argument when it is an object literal', () => {
    const call = expressionOf('f(a, { x: 1 });');
    expect(lastObjectArgument(call)?.['type']).toBe('ObjectExpression');
  });

  it('returns undefined when the last argument is not an object', () => {
    expect(lastObjectArgument(expressionOf('f(a, b);'))).toBeUndefined();
    expect(lastObjectArgument(expressionOf('f({ x: 1 }, b);'))).toBeUndefined();
  });

  it('returns undefined for a call without arguments', () => {
    expect(lastObjectArgument(expressionOf('f();'))).toBeUndefined();
  });
});

describe('optionsArgument', () => {
  it('returns the object literal at the index', () => {
    const result = optionsArgument(expressionOf('f(a, { x: 1 });'), 1);
    expect(typeof result === 'object' ? result['type'] : result).toBe('ObjectExpression');
  });

  it("returns 'missing' when there is no such argument", () => {
    expect(optionsArgument(expressionOf('f(a);'), 1)).toBe('missing');
  });

  it("returns 'opaque' for an identifier, a call and a spread", () => {
    expect(optionsArgument(expressionOf('f(a, opts);'), 1)).toBe('opaque');
    expect(optionsArgument(expressionOf('f(a, make());'), 1)).toBe('opaque');
    expect(optionsArgument(expressionOf('f(a, ...rest);'), 1)).toBe('opaque');
  });
});

describe('objectProperty', () => {
  const object = expressionOf('({ x: 1, "y": 2, [z]: 3, ["s"]: 4, w });');

  it('finds identifier and string-literal keys', () => {
    expect(objectProperty(object, 'x')).toBeDefined();
    expect(objectProperty(object, 'y')).toBeDefined();
  });

  it('finds a bracketed string-literal key by its value', () => {
    expect(objectProperty(object, 's')).toBeDefined();
  });

  it('matches a shorthand property by name', () => {
    expect(objectProperty(object, 'w')).toBeDefined();
  });

  it('never matches a computed non-literal key and returns undefined for an absent key', () => {
    expect(objectProperty(object, 'z')).toBeUndefined();
    expect(objectProperty(object, 'missing')).toBeUndefined();
  });
});

describe('hasOpaqueKey', () => {
  it('is false for plain keys, bracketed string literals, spreads and the empty object', () => {
    expect(hasOpaqueKey(expressionOf("({ x: 1, ['s']: 2 });"))).toBe(false);
    expect(hasOpaqueKey(expressionOf('({ ...a });'))).toBe(false);
    expect(hasOpaqueKey(expressionOf('({});'))).toBe(false);
  });

  it('is true for a bracketed identifier, call or number key', () => {
    expect(hasOpaqueKey(expressionOf('({ [k]: 1 });'))).toBe(true);
    expect(hasOpaqueKey(expressionOf('({ [f()]: 1 });'))).toBe(true);
    expect(hasOpaqueKey(expressionOf('({ [1]: 1 });'))).toBe(true);
  });

  it('is false for a node without properties', () => {
    expect(hasOpaqueKey(expressionOf('a;'))).toBe(false);
  });
});

describe('hasSpread', () => {
  it('detects a spread element', () => {
    expect(hasSpread(expressionOf('({ ...a, x: 1 });'))).toBe(true);
  });

  it('is false without a spread', () => {
    expect(hasSpread(expressionOf('({ x: 1 });'))).toBe(false);
    expect(hasSpread(expressionOf('({});'))).toBe(false);
  });
});

describe('propertyKeyName', () => {
  const object = expressionOf('({ x: 1, "y": 2, [z]: 3, ["s"]: 4, ...a });');
  const [x, y, computed, computedString, spread] = propertiesOf(object);

  it('returns identifier and string-literal key names', () => {
    expect(x && propertyKeyName(x)).toBe('x');
    expect(y && propertyKeyName(y)).toBe('y');
  });

  it('returns undefined for a computed identifier key', () => {
    expect(computed && propertyKeyName(computed)).toBeUndefined();
  });

  it('reads a computed string-literal key by its value', () => {
    expect(computedString && propertyKeyName(computedString)).toBe('s');
  });

  it('returns undefined for a spread element and a non-property', () => {
    expect(spread && propertyKeyName(spread)).toBeUndefined();
    expect(propertyKeyName(expressionOf('a;'))).toBeUndefined();
  });
});

describe('numericValue', () => {
  function valueOf(source: string): number | undefined {
    return numericValue(expressionOf(`(${source});`));
  }

  it('reads literals, numeric separators and unary minus', () => {
    expect(valueOf('5')).toBe(5);
    expect(valueOf('1_000')).toBe(1000);
    expect(valueOf('-1')).toBe(-1);
    expect(valueOf('0.5')).toBe(0.5);
  });

  it('keeps the sign of -0', () => {
    expect(Object.is(valueOf('-0'), -0)).toBe(true);
  });

  it('reads Infinity and Number.POSITIVE_INFINITY by syntax', () => {
    expect(valueOf('Infinity')).toBe(Infinity);
    expect(valueOf('-Infinity')).toBe(-Infinity);
    expect(valueOf('Number.POSITIVE_INFINITY')).toBe(Infinity);
  });

  it('reads a shadowed Infinity as syntax-Infinity (documented: no scope analysis)', () => {
    const body = (
      parse('const Infinity = 3; (Infinity);').program as unknown as { body: NodeRecord[] }
    ).body;
    const statement = body[1];
    const expression = statement?.['expression'];
    expect(
      typeof expression === 'object' && expression !== null
        ? numericValue(expression as NodeRecord)
        : 0,
    ).toBe(Infinity);
  });

  it('returns undefined for non-numeric expressions', () => {
    expect(valueOf('"5"')).toBeUndefined();
    expect(valueOf('x')).toBeUndefined();
    expect(valueOf('`5`')).toBeUndefined();
    expect(valueOf('1 + 2')).toBeUndefined();
  });
});

describe('calleeName', () => {
  it('returns an identifier callee name', () => {
    expect(calleeName(expressionOf('f();'))).toBe('f');
  });

  it('returns the member property name', () => {
    expect(calleeName(expressionOf('obj.method();'))).toBe('method');
  });

  it('returns undefined for a computed member and for a call-returning-call callee', () => {
    expect(calleeName(expressionOf("obj['method']();"))).toBeUndefined();
    expect(calleeName(expressionOf('f()();'))).toBeUndefined();
  });

  it('is usable on the arguments of a call', () => {
    const call = expressionOf('outer(inner());');
    const [inner] = argumentsOf(call);
    expect(inner && calleeName(inner)).toBe('inner');
  });
});
