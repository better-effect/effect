/*
Feature: Factory ops of a factory map (T-1334)
  As the author of `no-handle-in-op-body`
  I want to tell the op that a `wire` factory returns from any other op
  So that a handle made once per wiring is not reported as made on every run

  Scenario: an op returned by an arrow factory in a map given to wire
    Given `wire({ a: () => op('a')(body) })`
    Then the op build is a factory op

  Scenario: an op returned by a block, a method or a function expression
    Given factories written with `return`, a method shorthand and `function`
    Then each op build is a factory op

  Scenario: the map is held by a constant, returned by a function, or wrapped in satisfies
    Given the three holders
    Then each op build is a factory op

  Scenario: an op that is itself a member of the returned service is not a factory op
    Given `a: () => op('a')(async () => ({ get: op('get')(body) }))`
    Then the outer build is a factory op and the inner one is not

  Scenario: a map with a value member, an object handed to another call and a free function are not factory maps (exceptional)
    Given `{ n: 1, a: () => op(...) }`, `register({ a: () => op(...) })` and `const b = () => op(...)`
    Then none of the op builds is a factory op

  Scenario: a return nested in a branch is not the factory result (exceptional)
    Given a factory whose `return op(...)` sits inside an `if`
    Then the op build is not a factory op

Unit tests are generated from this BDD description.
*/
import { describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { isFactoryOpBuild } from '../../src/kit/factory-ops.ts';
import { findAll, parse } from '../support/parse.ts';

const isWire = (call: NodeRecord): boolean => {
  const callee = call['callee'] as NodeRecord | undefined;
  return callee?.['type'] === 'Identifier' && callee['name'] === 'wire';
};

/** For every `op(name)(body)` call of the source, in source order, whether it is a factory op. */
function flags(source: string): readonly boolean[] {
  const parsed = parse(source);
  const builds = findAll(parsed.program, (node) => {
    const record = node as unknown as NodeRecord;
    const callee = record['callee'] as NodeRecord | undefined;
    return (
      record['type'] === 'CallExpression' &&
      callee?.['type'] === 'CallExpression' &&
      (callee['callee'] as NodeRecord)['name'] === 'op'
    );
  });
  return builds.map((build) => isFactoryOpBuild(build as unknown as NodeRecord, isWire));
}

describe('isFactoryOpBuild', () => {
  it('[T-1334] an arrow factory in a map given to wire returns a factory op', () => {
    expect(flags("wire({ a: () => op('a')(async () => 1) });")).toEqual([true]);
  });

  it('[T-1334] a block return, a method and a function expression return factory ops', () => {
    const source = [
      'wire({',
      "  a: () => { return op('a')(async () => 1); },",
      "  b() { return op('b')(async () => 1); },",
      "  c: function () { return op('c')(async () => 1); },",
      '});',
    ].join('\n');
    expect(flags(source)).toEqual([true, true, true]);
  });

  it('[T-1334] a constant, a returned map and a satisfies expression hold a factory map', () => {
    const source = [
      "const a = { x: () => op('a')(async () => 1) };",
      "const b = () => ({ x: () => op('b')(async () => 1) });",
      "const c = { x: () => op('c')(async () => 1) } satisfies Factories;",
    ].join('\n');
    expect(flags(source)).toEqual([true, true, true]);
  });

  it('[T-1334] a spread next to the functions keeps the map a factory map', () => {
    expect(flags("const a = { ...base, x: () => op('a')(async () => 1) };")).toEqual([true]);
  });

  it('[T-1334] an op inside the returned service is not a factory op', () => {
    const source =
      "const a = { x: () => op('a')(async () => ({ get: op('get')(async () => 1) })) };";
    expect(flags(source)).toEqual([true, false]);
  });

  it('[T-1334] a map with a value member, an object given to another call and a free function are not factory maps', () => {
    const source = [
      "const a = { n: 1, x: () => op('a')(async () => 1) };",
      "register({ x: () => op('b')(async () => 1) });",
      "const c = () => op('c')(async () => 1);",
    ].join('\n');
    expect(flags(source)).toEqual([false, false, false]);
  });

  it('[T-1334] a return nested in a branch is not the factory result', () => {
    const source = "const a = { x: () => { if (y) { return op('a')(async () => 1); } } };";
    expect(flags(source)).toEqual([false]);
  });

  it('[T-1334] an empty map is not a factory map', () => {
    expect(flags("const a = {}; const b = () => op('b')(async () => 1);")).toEqual([false]);
  });
});
