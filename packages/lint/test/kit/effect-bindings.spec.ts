import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import {
  collectEffectBindings,
  isInsideEffectGenerator,
  resolveEffectMember,
} from '../../src/kit/effect-bindings.ts';
import { findAll, nodeOf, parse } from '../support/parse.ts';

describe('collectEffectBindings', () => {
  it('collects named, aliased, namespace, subpath and default imports', () => {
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

  it('ignores imports from other packages', () => {
    const parsed = parse("import { Effect } from 'not-effect';");
    expect(collectEffectBindings(parsed.program).size).toBe(0);
  });

  it('returns an empty map for a file without imports', () => {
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
  it('resolves member expressions, qualified type names and subpath identifiers', () => {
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

  it('does not resolve a shadowed Effect local', () => {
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

  it('does not resolve members of non-effect objects', () => {
    const parsed = parse("import { Effect } from 'effect';\nconst a = other.gen;");
    const bindings = collectEffectBindings(parsed.program);
    expect(resolveEffectMember(nodeOf(parsed, 'MemberExpression'), bindings)).toBeUndefined();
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

  it('is true inside nested callbacks of the generator', () => {
    const parsed = parse(source);
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'inner'), bindings)).toBe(true);
  });

  it('is false outside the generator', () => {
    const parsed = parse(source);
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'other'), bindings)).toBe(false);
  });

  it('is true inside an Effect.fn generator', () => {
    const parsed = parse(
      "import { Effect } from 'effect';\nconst f = Effect.fn('f')(function* () { yield* marker; });",
    );
    const bindings = collectEffectBindings(parsed.program);
    expect(isInsideEffectGenerator(nodeOf(parsed, 'Identifier', 'marker'), bindings)).toBe(true);
  });
});
