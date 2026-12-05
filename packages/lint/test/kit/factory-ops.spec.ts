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
    expect(flags("wire({ a: () => op('a')(async () => 1) });")).toStrictEqual([true]);
  });

  it('[T-1334] a block return, a method and a function expression return factory ops', () => {
    const source = [
      'wire({',
      "  a: () => { return op('a')(async () => 1); },",
      "  b() { return op('b')(async () => 1); },",
      "  c: function () { return op('c')(async () => 1); },",
      '});',
    ].join('\n');
    expect(flags(source)).toStrictEqual([true, true, true]);
  });

  it('[T-1334] a constant, a returned map and a satisfies expression hold a factory map', () => {
    const source = [
      "const a = { x: () => op('a')(async () => 1) };",
      "const b = () => ({ x: () => op('b')(async () => 1) });",
      "const c = { x: () => op('c')(async () => 1) } satisfies Factories;",
    ].join('\n');
    expect(flags(source)).toStrictEqual([true, true, true]);
  });

  it('[T-1334] a spread next to the functions keeps the map a factory map', () => {
    expect(flags("const a = { ...base, x: () => op('a')(async () => 1) };")).toStrictEqual([true]);
  });

  it('[T-1334] an op inside the returned service is not a factory op', () => {
    const source =
      "const a = { x: () => op('a')(async () => ({ get: op('get')(async () => 1) })) };";
    expect(flags(source)).toStrictEqual([true, false]);
  });

  it('[T-1334] a map with a value member, an object given to another call and a free function are not factory maps', () => {
    const source = [
      "const a = { n: 1, x: () => op('a')(async () => 1) };",
      "register({ x: () => op('b')(async () => 1) });",
      "const c = () => op('c')(async () => 1);",
    ].join('\n');
    expect(flags(source)).toStrictEqual([false, false, false]);
  });

  it('[T-1334] a return nested in a branch is not the factory result', () => {
    const source = "const a = { x: () => { if (y) { return op('a')(async () => 1); } } };";
    expect(flags(source)).toStrictEqual([false]);
  });

  it('[T-1334] an empty map is not a factory map', () => {
    expect(flags("const a = {}; const b = () => op('b')(async () => 1);")).toStrictEqual([false]);
  });
});
