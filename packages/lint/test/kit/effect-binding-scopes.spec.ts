import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import {
  collectEffectBindings,
  isHiddenInModule,
  isInsideEffectGenerator,
  resolveEffectMember,
} from '../../src/kit/effect-bindings.ts';
import { asRecord, isRecord } from '../../src/kit/ast.ts';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { nodeOf, parse } from '../support/parse.ts';
const SHADOWED_READS: readonly (readonly [string, string])[] = [
  [
    '[EFB-01] a var in a sibling block shadows the import @DL-134',
    'function f() { { var Effect = other; } return Effect.gen; }',
  ],
  [
    '[EFB-02] a var in a loop head shadows the import after the loop @DL-134',
    'const f = () => { for (var Effect of list) run(); return Effect.gen; };',
  ],
  [
    '[EFB-03] a destructured var in a branch shadows the import in a nested function @DL-134',
    'function f() { if (ok) { var { Effect } = other; } return () => Effect.gen; }',
  ],
  [
    '[EFB-04] a var in a switch case shadows the import after the switch @DL-134',
    'function f() { switch (key) { case 1: var Effect = other; } return Effect.gen; }',
  ],
  [
    '[EFB-05] a var in a block of a static block shadows the import @DL-134',
    'class C { static { { var Effect = other; } Effect.gen; } }',
  ],
  [
    '[EFB-06] a var in a block of a namespace shadows the import @DL-134',
    'namespace N { { var Effect = other; } Effect.gen; }',
  ],
  [
    '[EFB-07] [regression] a const of a case shadows the import in a later case @DL-134',
    'switch (key) { case 1: const Effect = other; break; default: Effect.gen; }',
  ],
  [
    '[EFB-08] [regression] a const of a case shadows the import in a case test @DL-134',
    'switch (key) { case Effect.gen: const Effect = other; }',
  ],
  [
    '[EFB-14] an exported namespace shadows the import in the enclosing namespace @DL-134',
    'namespace N { export namespace Effect { export const gen = 1; } Effect.gen; }',
  ],
  [
    '[EFB-15] a namespace with no export shadows the import in a nested function @DL-134',
    'namespace N { namespace Effect { export const gen = 1; } export const read = () => Effect.gen; }',
  ],
  [
    '[EFB-16] a namespace with a dotted name shadows the import by its first name @DL-134',
    'namespace N { namespace Effect.Inner { export const gen = 1; } Effect.gen; }',
  ],
  [
    '[EFB-17] an enum of a function shadows the import @DL-134',
    'function f() { enum Effect { gen } return Effect.gen; }',
  ],
  [
    '[EFB-18] an enum of a case shadows the import in the case @DL-134',
    'switch (key) { case 1: enum Effect { gen } Effect.gen; }',
  ],
  [
    '[EFB-19] an import alias of a namespace shadows the import @DL-134',
    'namespace N { import Effect = Other.Effect; Effect.gen; }',
  ],
  [
    '[EFB-20] a declared function of a namespace shadows the import @DL-134',
    'namespace N { export declare function Effect(): void; Effect.gen; }',
  ],
  [
    '[EFB-26] a namespace that exports an import alias shadows the import @DL-134',
    'namespace N { namespace Effect { export import gen = Other.gen; } Effect.gen; }',
  ],
];

const IMPORT_READS: readonly (readonly [string, string])[] = [
  [
    '[EFB-09] a const of a case does not shadow the import in the switch expression @DL-134',
    'switch (Effect.gen) { case 1: const Effect = other; }',
  ],
  [
    '[EFB-10] [regression] a var of a nested function does not shadow the import @DL-134',
    'function f() { function inner() { var Effect = other; } return Effect.gen; }',
  ],
  [
    '[EFB-11] [regression] a var of the body does not shadow the import in a parameter @DL-134',
    'function f(value = Effect.gen) { { var Effect = other; } }',
  ],
  [
    '[EFB-12] [regression] a const in a sibling block does not shadow the import @DL-134',
    'function f() { { const Effect = other; } return Effect.gen; }',
  ],
  [
    '[EFB-13] [regression] a var of a nested static block does not shadow the import @DL-134',
    'function f() { class C { static { var Effect = other; } } return Effect.gen; }',
  ],
  [
    '[EFB-21] [regression] a namespace that holds only types does not shadow the import @DL-134',
    'namespace N { namespace Effect { export type A = 1; } Effect.gen; }',
  ],
  [
    '[EFB-22] [regression] a namespace of a sibling scope does not shadow the import @DL-134',
    'namespace N { export namespace Effect { export const gen = 1; } } Effect.gen;',
  ],
  [
    '[EFB-23] [regression] an interface does not shadow the import @DL-134',
    'namespace N { interface Effect { a: 1 } Effect.gen; }',
  ],
  [
    '[EFB-24] [regression] a namespace of types with a private import alias does not shadow the import @DL-134',
    'namespace N { namespace Effect { import Key = Keys.Id; export type Id = Key; } Effect.gen; }',
  ],
  [
    '[EFB-25] [regression] a private import alias in a nested namespace of types does not shadow the import @DL-134',
    'namespace N { namespace Effect { export namespace Inner { import Key = Keys.Id; export type Id = Key; } } Effect.gen; }',
  ],
];

function effectGenIn(code: string): ReturnType<typeof resolveEffectMember> {
  const parsed = parse(`import { Effect } from 'effect';\n${code}`);
  const bindings = collectEffectBindings(parsed.program);
  return resolveEffectMember(nodeOf(parsed, 'MemberExpression', 'Effect.gen'), bindings);
}

describe('resolveEffectMember in the scope of a local name', () => {
  for (const [title, code] of SHADOWED_READS) {
    it(title, () => {
      expect(effectGenIn(code)).toBeUndefined();
    });
  }

  for (const [title, code] of IMPORT_READS) {
    it(title, () => {
      expect(effectGenIn(code)).toStrictEqual({ module: 'Effect', member: 'gen' });
    });
  }
});

const TYPE_READS_OF_THE_IMPORT: readonly (readonly [string, string])[] = [
  [
    '[EFB-36] a parameter does not hide the import in a type name',
    'function f(Effect: A) { let b: Effect.Effect; }',
  ],
  [
    '[EFB-37] a const and a hoisted var do not hide the import in a type name',
    'function f() { let b: Effect.Effect; { const Effect = a; } { var Effect = a; } }',
  ],
];

const TYPE_READS_OF_A_LOCAL: readonly (readonly [string, string])[] = [
  [
    '[EFB-38] a namespace that holds only types hides the import in a type name',
    'namespace N { namespace Effect { export type Effect = 1; } let b: Effect.Effect; }',
  ],
  [
    '[EFB-39] [regression] an enum hides the import in a type name',
    'function f() { enum Effect { Effect } let b: Effect.Effect; }',
  ],
  [
    '[EFB-40] [regression] an import alias hides the import in a type name',
    'namespace N { import Effect = Other.Effect; let b: Effect.Effect; }',
  ],
  [
    '[EFB-41] [regression] a parameter hides the import in a typeof type',
    'function f(Effect: A) { let b: typeof Effect.Effect; }',
  ],
];

function effectTypeIn(code: string): ReturnType<typeof resolveEffectMember> {
  const parsed = parse(`import { Effect } from 'effect';\n${code}`);
  const bindings = collectEffectBindings(parsed.program);
  return resolveEffectMember(nodeOf(parsed, 'TSQualifiedName', 'Effect.Effect'), bindings);
}

describe('resolveEffectMember in a type position', () => {
  for (const [title, code] of TYPE_READS_OF_THE_IMPORT) {
    it(title, () => {
      expect(effectTypeIn(code)).toStrictEqual({ module: 'Effect', member: 'Effect' });
    });
  }

  for (const [title, code] of TYPE_READS_OF_A_LOCAL) {
    it(title, () => {
      expect(effectTypeIn(code)).toBeUndefined();
    });
  }
});

describe('isHiddenInModule', () => {
  it('[EFB-42] a parameter hides a name and a declaration of the module does not', () => {
    const parsed = parse('class Store {}\nfunction f(Store: A) { Store.live; }\nStore.test;');
    const objectOf = (text: string): NodeRecord => {
      const { object } = asRecord(nodeOf(parsed, 'MemberExpression', text));
      assert(isRecord(object), `the read ${text} has no object`);
      return object;
    };
    expect(isHiddenInModule(objectOf('Store.live'), 'Store')).toBe(true);
    expect(isHiddenInModule(objectOf('Store.test'), 'Store')).toBe(false);
  });

  it('[EFB-43] a node with no parent is not hidden (exceptional)', () => {
    expect(isHiddenInModule({ type: 'Identifier', name: 'Store' }, 'Store')).toBe(false);
  });
});

describe('isInsideEffectGenerator', () => {
  const source = [
    "import { Effect } from 'effect';",
    'const program = Effect.gen(function* () {',
    '  const xs = [1].map(() => inner);',
    '});',
    'const outside = other;',
  ].join('\n');

  it('[EFB-33] is true inside nested callbacks of the generator', () => {
    const parsed = parse(source);
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'inner'), bindings)).toBe(true);
  });

  it('[EFB-34] is false outside the generator', () => {
    const parsed = parse(source);
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'other'), bindings)).toBe(false);
  });

  it('[EFB-35] is true inside an Effect.fn generator', () => {
    const parsed = parse(
      "import { Effect } from 'effect';\nconst f = Effect.fn('f')(function* () { yield* marker; });",
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'marker'), bindings)).toBe(true);
  });
});
