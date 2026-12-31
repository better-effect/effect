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
import { findAll, nodeOf, parse } from '../support/parse.ts';

describe('collectEffectBindings', () => {
  it('[EFB-27] collects named, aliased, namespace, subpath and default imports', () => {
    const parsed = parse(
      [
        "import { Effect, Data as D } from 'effect';",
        "import * as Fx from 'effect/Effect';",
        "import { gen } from 'effect/Effect';",
        "import Duration from 'effect/Duration';",
        "import * as E from 'effect';",
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(bindings.get('Effect')).toStrictEqual({
      local: 'Effect',
      module: 'Effect',
      source: 'effect',
      shape: 'named',
    });
    expect(bindings.get('D')?.module).toBe('Data');
    expect(bindings.get('Fx')).toMatchObject({ module: 'Effect', shape: 'namespace' });
    expect(bindings.get('gen')).toMatchObject({ source: 'effect/Effect', shape: 'named' });
    expect(bindings.get('Duration')).toMatchObject({ module: 'Duration', shape: 'default' });
    expect(bindings.get('E')).toMatchObject({ module: '*', shape: 'namespace' });
  });

  it('[EFB-28] ignores imports from other packages', () => {
    const parsed = parse("import { Effect } from 'not-effect';");
    expect(collectEffectBindings(parsed.program).size).toBe(0);
  });

  it('[EFB-29] returns an empty map for a file without imports', () => {
    expect(collectEffectBindings(parse('const a = 1;').program).size).toBe(0);
  });

  it('[OTB-01] collects a named barrel import of the opentelemetry package', () => {
    const parsed = parse("import { OtelTracer } from '@effect/opentelemetry';");
    expect(collectEffectBindings(parsed.program).get('OtelTracer')).toStrictEqual({
      local: 'OtelTracer',
      module: 'opentelemetry',
      source: '@effect/opentelemetry',
      shape: 'named',
    });
  });

  it('[OTB-02] collects a namespace import of an opentelemetry subpath', () => {
    const parsed = parse("import * as NodeSdk from '@effect/opentelemetry/NodeSdk';");
    expect(collectEffectBindings(parsed.program).get('NodeSdk')).toMatchObject({
      module: 'opentelemetry/NodeSdk',
      shape: 'namespace',
    });
  });

  it('[OTB-03] collects a default import of an opentelemetry subpath', () => {
    const parsed = parse("import NodeSdk from '@effect/opentelemetry/NodeSdk';");
    expect(collectEffectBindings(parsed.program).get('NodeSdk')).toStrictEqual({
      local: 'NodeSdk',
      module: 'opentelemetry/NodeSdk',
      source: '@effect/opentelemetry/NodeSdk',
      shape: 'default',
    });
  });

  it('[OTB-04] [regression] collects a named import of the observability barrel', () => {
    const parsed = parse("import { OtlpTracer } from 'effect/unstable/observability';");
    expect(collectEffectBindings(parsed.program).get('OtlpTracer')?.module).toBe(
      'unstable/observability',
    );
  });

  it('[OTB-05] [regression] ignores the platform package and a longer package name', () => {
    const parsed = parse(
      [
        "import { NodeHttpClient } from '@effect/platform';",
        "import { thing } from '@effect/opentelemetry-extra';",
      ].join('\n'),
    );
    expect(collectEffectBindings(parsed.program).size).toBe(0);
  });
});

describe('resolveEffectMember', () => {
  it('[EFB-30] resolves member expressions, qualified type names and subpath identifiers', () => {
    const parsed = parse(
      [
        "import { Effect } from 'effect';",
        "import { gen } from 'effect/Effect';",
        'const a = Effect.gen;',
        'let b: Effect.Effect<number>;',
        'const c = gen;',
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(
      resolveEffectMember(nodeOf(parsed, 'MemberExpression', 'Effect.gen'), bindings),
    ).toStrictEqual({
      module: 'Effect',
      member: 'gen',
    });
    expect(
      resolveEffectMember(nodeOf(parsed, 'TSQualifiedName', 'Effect.Effect'), bindings),
    ).toStrictEqual({
      module: 'Effect',
      member: 'Effect',
    });
    expect(resolveEffectMember(nodeOf(parsed, 'Identifier', 'gen'), bindings)).toStrictEqual({
      module: 'Effect',
      member: 'gen',
    });
  });

  it('[OTB-06] resolves the identifier of a telemetry barrel member', () => {
    const parsed = parse(
      [
        "import { OtelTracer } from '@effect/opentelemetry';",
        'const layer = OtelTracer.layer;',
      ].join('\n'),
    );
    const [identifier] = findAll(
      nodeOf(parsed, 'MemberExpression', 'OtelTracer.layer'),
      (node) => parsed.sourceCode.getText(node) === 'OtelTracer',
    );
    assert(identifier !== undefined);
    expect(resolveEffectMember(identifier, collectEffectBindings(parsed.program))).toStrictEqual({
      module: 'opentelemetry',
      member: 'OtelTracer',
    });
  });

  it('[EFB-31] does not resolve a shadowed Effect local', () => {
    const parsed = parse(
      [
        "import { Effect } from 'effect';",
        'function f(Effect: { gen: number }) { return Effect.gen; }',
      ].join('\n'),
    );
    const bindings = collectEffectBindings(parsed.program);
    const inner = nodeOf(parsed, 'MemberExpression', 'Effect.gen');
    expect(resolveEffectMember(inner, bindings)).toBeUndefined();
  });

  it('[EFB-32] does not resolve members of non-effect objects', () => {
    const parsed = parse("import { Effect } from 'effect';\nconst a = other.gen;");
    const bindings = collectEffectBindings(parsed.program);
    expect(resolveEffectMember(nodeOf(parsed, 'MemberExpression'), bindings)).toBeUndefined();
  });

  it('[EFB-44] resolves a computed read with a string literal to its module and member', () => {
    expect(readsOf("import { Option } from 'effect';\nOption['product'](a, b);")).toStrictEqual([
      ["Option['product']", { module: 'Option', member: 'product' }],
    ]);
  });

  it('[EFB-45] resolves two computed keys of a namespace and decodes a Unicode escape', () => {
    expect(readsOf("import * as E from 'effect';\nE['Option']['s\\u006fme'](1);")).toStrictEqual([
      ["E['Option']['s\\u006fme']", { module: 'Option', member: 'some' }],
      ["E['Option']", { module: '*', member: 'Option' }],
    ]);
  });

  it('[EFB-46] resolves a computed read of a renamed import and of a subpath namespace', () => {
    const code = [
      "import { Option as O } from 'effect';",
      "import * as Opt from 'effect/Option';",
      "O['some'](1);",
      "Opt['none'];",
    ].join('\n');
    expect(readsOf(code)).toStrictEqual([
      ["O['some']", { module: 'Option', member: 'some' }],
      ["Opt['none']", { module: 'Option', member: 'none' }],
    ]);
  });

  it('[EFB-47] [regression] leaves a key that is no string literal unresolved', () => {
    const code = [
      "import { Option } from 'effect';",
      'Option[some];',
      'Option[key()];',
      'Option[1];',
      'Option[true];',
      'Option[null];',
      'Option[`some`];',
      `Option[\`so\${me}\`];`,
    ].join('\n');
    expect(readsOf(code)).toStrictEqual([
      ['Option[some]', undefined],
      ['Option[key()]', undefined],
      ['Option[1]', undefined],
      ['Option[true]', undefined],
      ['Option[null]', undefined],
      ['Option[`some`]', undefined],
      [`Option[\`so\${me}\`]`, undefined],
    ]);
  });

  it('[EFB-48] [regression] leaves a computed read of a shadowed or foreign root unresolved', () => {
    const code = [
      "import { Option } from 'effect';",
      "import { Effect } from 'not-effect';",
      "function a(Option: A) { Option['some']; }",
      "function b() { const Option = other; Option['none']; }",
      "function c() { if (ok) { var Option = other; } Option['all']; }",
      "function d() { enum Option { x } Option['map']; }",
      "namespace e { export namespace Option { export const x = 1; } Option['zip']; }",
      "other['product'];",
      "Effect['gen'];",
    ].join('\n');
    expect(readsOf(code)).toStrictEqual([
      ["Option['some']", undefined],
      ["Option['none']", undefined],
      ["Option['all']", undefined],
      ["Option['map']", undefined],
      ["Option['zip']", undefined],
      ["other['product']", undefined],
      ["Effect['gen']", undefined],
    ]);
  });
});

function readsOf(
  code: string,
): readonly (readonly [string, ReturnType<typeof resolveEffectMember>])[] {
  const parsed = parse(code);
  const bindings = collectEffectBindings(parsed.program);
  const members = findAll(
    parsed.program,
    (node) => Reflect.get(node, 'type') === 'MemberExpression',
  );
  return members.map((node) => [
    parsed.sourceCode.getText(node),
    resolveEffectMember(node, bindings),
  ]);
}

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
