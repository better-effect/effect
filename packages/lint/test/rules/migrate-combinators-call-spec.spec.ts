import { assert, describe, expect, it } from '@rstest/core';
import type { NodeRecord } from '../../src/kit/ast.ts';
import { asNode, asRecord, isRecord } from '../../src/kit/ast.ts';
import type { CoreCallee } from '../../src/kit/core-callee.ts';
import { callSpecOf, queryOf } from '../../src/rules/migrate-combinators/suggest.ts';
import type { InvalidCase } from '../harness.ts';
import { runRuleCases } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { nodeOf, parse } from '../support/parse.ts';

const CORE = new Set([
  'all',
  'any',
  'mapError',
  'op',
  'provide',
  'race',
  'recover',
  'settle',
  'timeout',
]);
const EFFECT_CORE = new Set(['Effect.catchTag', 'Effect.catchTags', 'Effect.forEach']);

function effectName(callee: NodeRecord): string | undefined {
  const object = callee['object'];
  const property = callee['property'];
  if (
    callee['type'] !== 'MemberExpression' ||
    !isRecord(object) ||
    object['type'] !== 'Identifier' ||
    object['name'] !== 'Effect' ||
    !isRecord(property) ||
    property['type'] !== 'Identifier'
  ) {
    return undefined;
  }
  return `Effect.${String(property['name'])}`;
}

const coreOf: CoreCallee = (callee) => {
  if (!isRecord(callee)) return undefined;
  if (callee['type'] === 'Identifier') {
    const name = String(callee['name']);
    return CORE.has(name) ? name : undefined;
  }
  const name = effectName(callee);
  return name !== undefined && EFFECT_CORE.has(name) ? name : undefined;
};

function expressionOf(code: string): {
  readonly node: NodeRecord;
  readonly text: (node: NodeRecord) => string;
} {
  const parsed = parse(code);
  const expression = asRecord(nodeOf(parsed, 'ExpressionStatement'))['expression'];
  assert(isRecord(expression), 'the statement has no expression');
  return { node: expression, text: (node) => parsed.sourceCode.getText(asNode(node)) };
}

function callSpec(code: string) {
  const parsed = expressionOf(code);
  return callSpecOf(parsed.node, coreOf, parsed.text);
}

function query(code: string): string | undefined {
  const parsed = expressionOf(code);
  return queryOf(parsed.node, coreOf, parsed.text);
}

const resultType = 'ReturnType<typeof f>';
const callLines = (...lines: string[]): string => lines.join('\n');
const callHeader = "import { Effect } from 'effect';";

describe('lint/migrate-combinators-call-spec', () => {
  it('[T-494-01] a required inline spec reads its error and dependency types', () => {
    expect(callSpec("op<{ errors: E; deps: D }>('n')(fn)")).toStrictEqual({
      error: 'E',
      deps: 'D',
    });
    expect(callSpec("op<{ errors: E }>('n')(fn)")).toStrictEqual({ error: 'E', deps: '{}' });
    expect(callSpec("op<{ deps: D }>('n')(fn)")).toStrictEqual({ error: 'never', deps: 'D' });
    expect(callSpec("op('n')(fn)")).toStrictEqual({ error: 'never', deps: '{}' });
  });

  it('[T-494-02] optional inline members use the core defaults', () => {
    expect(callSpec("op<{ errors?: E; deps: D }>('n')(fn)")).toStrictEqual({
      error: 'never',
      deps: 'D',
    });
    expect(callSpec("op<{ errors: E; deps?: D }>('n')(fn)")).toStrictEqual({
      error: 'E',
      deps: '{}',
    });
    expect(callSpec("op<{ errors?: E; deps?: D }>('n')(fn)")).toStrictEqual({
      error: 'never',
      deps: '{}',
    });
  });

  it('[T-494-03] quoted inline keys use the same required and optional rules', () => {
    expect(callSpec(`op<{ "errors": E; 'deps'?: D }>('n')(fn)`)).toStrictEqual({
      error: 'E',
      deps: '{}',
    });
    expect(callSpec(`op<{ "errors": E; 'deps': D }>('n')(fn)`)).toStrictEqual({
      error: 'E',
      deps: 'D',
    });
  });

  it('[T-494-04] copied union and nested types stay grouped where needed', () => {
    expect(callSpec("op<{ deps: A | B }>('n')(fn)")).toStrictEqual({
      error: 'never',
      deps: '(A | B)',
    });
    expect(callSpec("op<{ deps: A extends B ? C : D }>('n')(fn)")).toStrictEqual({
      error: 'never',
      deps: '(A extends B ? C : D)',
    });
    expect(callSpec("op<{ deps: (value: A) => B }>('n')(fn)")).toStrictEqual({
      error: 'never',
      deps: '((value: A) => B)',
    });
    expect(callSpec("op<{ deps: new (value: A) => B }>('n')(fn)")).toStrictEqual({
      error: 'never',
      deps: '(new (value: A) => B)',
    });
    expect(callSpec("op<{ errors: A extends B ? C : D }>('n')(fn)")).toStrictEqual({
      error: '(A extends B ? C : D)',
      deps: '{}',
    });
    expect(callSpec("op<{ errors: (value: A) => B }>('n')(fn)")).toStrictEqual({
      error: '((value: A) => B)',
      deps: '{}',
    });
    expect(callSpec("op<{ errors: new (value: A) => B }>('n')(fn)")).toStrictEqual({
      error: '(new (value: A) => B)',
      deps: '{}',
    });
    expect(callSpec("op<{ errors: A | B; deps: Plain }>('n')(fn)")).toStrictEqual({
      error: 'A | B',
      deps: 'Plain',
    });
  });

  it('[regression] named and unsupported inline specs keep the legacy query', () => {
    for (const spec of [
      'Spec',
      "{ ['errors']: E; deps: D }",
      '{ [errors]: E; deps: D }',
      '{ [key: string]: E; deps: D }',
      '{ errors(): E; deps: D }',
      '{ errors: E; deps: D; "errors": Other }',
      "{ errors: E; deps: D; 'deps': Other }",
    ]) {
      const source = `op<${spec}>('n')(fn)`;
      const migrated = `ReturnType<ReturnType<typeof op<${spec}>>>`;
      expect(callSpec(source)).toStrictEqual({
        error: `ErrorOf<${migrated}>`,
        deps: `Deps<${migrated}>`,
      });
    }
  });

  it('[T-494-06] combinators use flat error and dependency parts', () => {
    expect(callSpec('all(xs.map(f))')).toStrictEqual({
      error: `ErrorOf<${resultType}>`,
      deps: `Deps<${resultType}>`,
    });
    expect(callSpec('race(xs.map(f))')).toStrictEqual({
      error: `ErrorOf<${resultType}>`,
      deps: `Deps<${resultType}>`,
    });
    expect(callSpec('any(xs.map(f))')).toStrictEqual({
      error: `ErrorOf<${resultType}>`,
      deps: `Deps<${resultType}>`,
    });
    expect(callSpec('all([f(), g])')).toStrictEqual({
      error: `ErrorOf<${resultType}> | ErrorOf<typeof g>`,
      deps: `Deps<${resultType}> & Deps<typeof g>`,
    });
    expect(callSpec('settle(f())')).toStrictEqual({ error: 'never', deps: `Deps<${resultType}>` });
    expect(callSpec('timeout(f(), 10)')).toStrictEqual({
      error: `ErrorOf<${resultType}> | TimeoutLimitError`,
      deps: `Deps<${resultType}>`,
    });
    expect(callSpec("provide(f(), { a: 1, 'b': 2 })")).toStrictEqual({
      error: `ErrorOf<${resultType}>`,
      deps: `Omit<Deps<${resultType}>, 'a' | 'b'>`,
    });
    expect(callSpec('Effect.forEach(xs, f)')).toStrictEqual({
      error: `ErrorOf<${resultType}>`,
      deps: `Deps<${resultType}>`,
    });
    expect(callSpec('timeout(settle(f()), 10)')).toStrictEqual({
      error: 'never | TimeoutLimitError',
      deps: `Deps<${resultType}>`,
    });
    expect(callSpec("all([op<{ deps: A | B }>('n')(fn), c])")).toStrictEqual({
      error: 'never | ErrorOf<typeof c>',
      deps: '(A | B) & Deps<typeof c>',
    });
  });

  it('[T-494-07] recovery keeps grouped dependency parts and handler errors', () => {
    expect(
      callSpec("recover(op<{ errors: Boom; deps: A | B }>('n')(fn), { Boom: handler })"),
    ).toStrictEqual({
      error: "Exclude<Boom, { readonly name: 'Boom' }>",
      deps: '(A | B)',
    });
    expect(callSpec('Effect.catchTags(f(), { Boom: handler })')).toStrictEqual({
      error: `Exclude<ErrorOf<${resultType}>, { readonly name: 'Boom' }> | ErrorOf<ReturnType<typeof handler>>`,
      deps: `Deps<${resultType}> & Deps<ReturnType<typeof handler>>`,
    });
    expect(callSpec("Effect.catchTag(f(), 'Boom', handler)")).toStrictEqual({
      error: `Exclude<ErrorOf<${resultType}>, { readonly name: 'Boom' }> | ErrorOf<ReturnType<typeof handler>>`,
      deps: `Deps<${resultType}> & Deps<ReturnType<typeof handler>>`,
    });
    expect(
      callSpec("Effect.catchTags(op<{ errors: Boom; deps: A | B }>('n')(fn), { Boom: handler })"),
    ).toStrictEqual({
      error: "Exclude<Boom, { readonly name: 'Boom' }> | ErrorOf<ReturnType<typeof handler>>",
      deps: '(A | B) & Deps<ReturnType<typeof handler>>',
    });
  });

  it('[T-494-13] leading type operators stay grouped after another operand', () => {
    const operand = "op<{ errors: | A | B; deps: & C & D }>('n')(fn)";
    expect(callSpec(operand)).toStrictEqual({ error: '(| A | B)', deps: '(& C & D)' });
    expect(query(operand)).toBe(
      'ReturnType<ReturnType<typeof op<{ errors: | A | B; deps: & C & D }>>>',
    );
    const spec = callSpec(`all([f(), ${operand}])`);
    expect(spec).toStrictEqual({
      error: `ErrorOf<${resultType}> | (| A | B)`,
      deps: `Deps<${resultType}> & (& C & D)`,
    });
    const alias = `type S = { errors: ${String(spec?.error)}; deps: ${String(spec?.deps)} };`;
    expect(() => parse(alias)).not.toThrow();
  });

  it('[T-494-13] a leading ampersand on errors and a leading bar on deps stay grouped', () => {
    expect(callSpec("op<{ errors: & A & B; deps: | C | D }>('n')(fn)")).toStrictEqual({
      error: '(& A & B)',
      deps: '(| C | D)',
    });
  });

  it('[regression] invalid inputs keep their current fallback', () => {
    for (const source of [
      'timeout(f())',
      'provide(f(), { [k]: 1 })',
      `provide(f(), { "it's": 1 })`,
      'provide(f(), { ...x })',
      'provide(f(), make())',
      'provide(f())',
      'race({ a: f() })',
      'race([f()], 1)',
      'all([])',
      'all([...xs])',
      'all([1])',
      'all()',
      'all(xs.map((x) => { return f(x); }))',
      "all(xs['map']((x) => f(x)))",
      'all(xs.map((x) => f(x), y))',
      'all(xs.map(...fs))',
      'settle(...xs)',
      'mapError(f(), g)',
      'all({ a: f(), ...rest })',
    ]) {
      expect([source, callSpec(source)]).toStrictEqual([source, { error: '', deps: undefined }]);
    }
    expect(callSpec('recover(f(), h)')).toStrictEqual({
      error: '',
      deps: `Deps<${resultType}>`,
    });
  });

  it('[regression] queryOf keeps its legacy text for nested and quoted specs', () => {
    expect(query('settle(f())')).toBe(`Op<unknown, never, Deps<${resultType}>>`);
    expect(query('timeout(settle(f()), 10)')).toBe(
      `Op<unknown, ErrorOf<Op<unknown, never, Deps<${resultType}>>> | TimeoutLimitError, Deps<Op<unknown, never, Deps<${resultType}>>>>`,
    );
    const migrated = expressionOf(`op<{ "errors": E; 'deps': D }>('n')(fn)`);
    expect(queryOf(migrated.node, coreOf, migrated.text)).toBe(
      `ReturnType<ReturnType<typeof op<{ "errors": E; 'deps': D }>>>`,
    );
    const nested = expressionOf("timeout(settle(op<{ errors: E; deps: D }>('n')(fn)), 10)");
    expect(queryOf(nested.node, coreOf, nested.text)).toBe(
      `Op<unknown, ErrorOf<Op<unknown, never, Deps<ReturnType<ReturnType<typeof op<{ errors: E; deps: D }>>>>>> | TimeoutLimitError, Deps<Op<unknown, never, Deps<ReturnType<ReturnType<typeof op<{ errors: E; deps: D }>>>>>>>`,
    );
  });

  it('[T-494-10] a nested literal operand keeps its legacy query and flat spec parts', () => {
    const nested = expressionOf("timeout(settle(op<{ errors: E; deps: D }>('n')(fn)), 10)");
    expect(queryOf(nested.node, coreOf, nested.text)).toBe(
      `Op<unknown, ErrorOf<Op<unknown, never, Deps<ReturnType<ReturnType<typeof op<{ errors: E; deps: D }>>>>>> | TimeoutLimitError, Deps<Op<unknown, never, Deps<ReturnType<ReturnType<typeof op<{ errors: E; deps: D }>>>>>>>`,
    );
    expect(callSpecOf(nested.node, coreOf, nested.text)).toStrictEqual({
      error: 'never | TimeoutLimitError',
      deps: 'D',
    });
  });
});

const generatorCase: InvalidCase = {
  name: '[migrate-gen] a settled inline operand keeps grouped dependencies beside a later operand',
  filename: 'src/sample.ts',
  code: callLines(
    callHeader,
    'const make = Effect.gen(function* () {',
    "  yield* settle(op<{ deps: A | B }>('inline')(async () => 1));",
    '  return yield* load();',
    '});',
  ),
  errors: [report('autoGen')],
  output: callLines(
    callHeader,
    "const make = op<{ errors: never | ErrorOf<ReturnType<typeof load>>; deps: (A | B) & Deps<ReturnType<typeof load>> }>('make')(async ({ use }) => {",
    "  await use(settle(op<{ deps: A | B }>('inline')(async () => 1)));",
    '  return await use(load());',
    '});',
  ),
};

runRuleCases(
  'migrate-combinators-call-spec',
  migrateGenRule,
  { valid: [], invalid: [generatorCase] },
  { hosts: ['eslint', 'oxlint'] },
);
