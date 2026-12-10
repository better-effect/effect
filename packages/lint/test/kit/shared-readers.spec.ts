import { describe, expect, it } from '@rstest/core';
import { asNode, asRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { betterEffectNames, betterEffectNamespaces } from '../../src/kit/better-effect-imports.ts';
import { hasOpaqueKey, hasSpread, objectProperty, propertyKeyName } from '../../src/kit/options.ts';
import { memberName } from '../../src/kit/scan.ts';
import { nodeOf, parse } from '../support/parse.ts';

const literalOf = (code: string): NodeRecord => asRecord(nodeOf(parse(code), 'ObjectExpression'));

const keyOf = (object: NodeRecord, key: string): string | undefined => {
  const found = objectProperty(object, key);
  return found === undefined ? undefined : propertyKeyName(found);
};

const answersOf = (object: NodeRecord): readonly unknown[] => [
  keyOf(object, 'a'),
  hasOpaqueKey(object),
  hasSpread(object),
];

const IMPORTS = [
  "import type { Op } from '@better-effect/core';",
  "import { type Result, retry as again } from '@better-effect/schedule';",
  "import { cell } from '@better-effect/kit/cache';",
  "import { run } from 'other';",
  "import '@better-effect/test';",
  "import * as core from '@better-effect/core';",
  "import * as wire from '@better-effect/kit/wire';",
  "import type * as types from '@better-effect/sync';",
  "import * as foreign from 'other';",
].join('\n');

describe('the merged kit readers', () => {
  it('[SR-01] [regression] objectProperty, hasOpaqueKey and hasSpread on a literal and on malformed records', () => {
    expect(answersOf(literalOf('const o = { a: 1, [k]: 2, ...rest };'))).toStrictEqual([
      'a',
      true,
      true,
    ]);
    expect(answersOf(literalOf('const o = { a: 1 };'))).toStrictEqual(['a', false, false]);
    expect(objectProperty(literalOf('const o = { a: 1 };'), 'missing')).toBeUndefined();
    expect(answersOf({})).toStrictEqual([undefined, false, false]);
    expect(answersOf({ properties: [null] })).toStrictEqual([undefined, false, false]);
  });

  it('[SR-02] [regression] betterEffectNames and betterEffectNamespaces skip type-only, foreign and side-effect imports', () => {
    const { program } = parse(IMPORTS);
    expect([...betterEffectNames(program)]).toStrictEqual([
      ['again', { pkg: 'schedule', name: 'retry' }],
      ['cell', { pkg: 'cache', name: 'cell' }],
    ]);
    expect([...betterEffectNamespaces(program)]).toStrictEqual([
      ['core', 'core'],
      ['wire', 'wire'],
    ]);
    const namespace = { type: 'ImportNamespaceSpecifier', local: { name: 'x' } };
    const source = { value: '@better-effect/core' };
    const malformed = asNode({
      body: [
        { type: 'ImportDeclaration', source, specifiers: [null] },
        { type: 'ImportDeclaration', source },
        { type: 'ImportDeclaration', specifiers: [namespace] },
      ],
    });
    expect([...betterEffectNames(malformed)]).toStrictEqual([]);
    expect([...betterEffectNamespaces(malformed)]).toStrictEqual([]);
  });

  it('[SR-03] [regression] memberName on a plain, a computed and a private member, and on null', () => {
    const parsed = parse("a.b; a['b']; class Box { #b; read() { return this.#b; } }");
    expect(memberName(nodeOf(parsed, 'MemberExpression', 'a.b'))).toBe('b');
    expect(memberName(nodeOf(parsed, 'MemberExpression', "a['b']"))).toBeUndefined();
    expect(memberName(nodeOf(parsed, 'MemberExpression', 'this.#b'))).toBe('b');
    expect(memberName(null)).toBeUndefined();
  });
});
