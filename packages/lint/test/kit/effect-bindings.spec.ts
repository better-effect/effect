import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { collectEffectBindings, resolveEffectMember } from '../../src/kit/effect-bindings.ts';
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
