import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { asRecord, isRecord } from '../../src/kit/ast.ts';
import { BE_PACKAGES } from '../../src/kit/better-effect-imports.ts';
import { coreCalleeOf } from '../../src/kit/core-callee.ts';
import { collectEffectBindings, declaredBy } from '../../src/kit/effect-bindings.ts';
import { CONSTRUCTOR_UNIT_MS, GRAMMAR_UNIT_MS } from '../../src/kit/duration-grammar.ts';
import { DURATION_UNIT_MS, scaled } from '../../src/kit/duration.ts';
import { DEFAULT_EDGE_DIRS, DEFAULT_HARD_DEADLINE_EDGES } from '../../src/kit/edges.ts';
import { declaredNames, emittedName } from '../../src/kit/emitted-names.ts';
import { FAILURE_TAG_KEYS } from '../../src/kit/failure-tag.ts';
import { LEASE_METHODS, PERMIT_METHODS, RESOURCE_FACTORIES } from '../../src/kit/handles.ts';
import { hasPendingInnerUse } from '../../src/kit/ownership.ts';
import { RENAMED_API } from '../../src/kit/renamed-api.ts';
import { typeofRoots } from '../../src/kit/spec-scope.ts';
import { CONTEXT_MEMBER_ORDER } from '../../src/kit/text.ts';
import { DEFAULT_WRAPPERS } from '../../src/kit/wrappers.ts';
import {
  DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS,
  noDuplicateErrorNameRule,
} from '../../src/rules/no-duplicate-error-name.ts';
import { nodeOf, parse } from '../support/parse.ts';

const TABLES: ReadonlyArray<readonly [string, unknown]> = [
  ['BE_PACKAGES', BE_PACKAGES],
  ['GRAMMAR_UNIT_MS', GRAMMAR_UNIT_MS],
  ['CONSTRUCTOR_UNIT_MS', CONSTRUCTOR_UNIT_MS],
  ['DURATION_UNIT_MS', DURATION_UNIT_MS],
  ['DEFAULT_EDGE_DIRS', DEFAULT_EDGE_DIRS],
  ['DEFAULT_HARD_DEADLINE_EDGES', DEFAULT_HARD_DEADLINE_EDGES],
  ['FAILURE_TAG_KEYS', FAILURE_TAG_KEYS],
  ['RESOURCE_FACTORIES', RESOURCE_FACTORIES],
  ['LEASE_METHODS', LEASE_METHODS],
  ['PERMIT_METHODS', PERMIT_METHODS],
  ['RENAMED_API', RENAMED_API],
  ['CONTEXT_MEMBER_ORDER', CONTEXT_MEMBER_ORDER],
  ['DEFAULT_WRAPPERS', DEFAULT_WRAPPERS],
  ['DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS', DEFAULT_DUPLICATE_ERROR_NAME_OPTIONS],
];

function isDeeplyFrozen(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(isDeeplyFrozen);
}

function scaledText(expression: string, multiplier: number): string {
  const parsed = parse(`const d = ${expression};`);
  const init = asRecord(nodeOf(parsed, 'VariableDeclarator'))['init'];
  assert(isRecord(init), 'the declarator has no initializer');
  return scaled(init, multiplier, parsed.sourceCode);
}

function declaredIn(text: string, type: string): readonly string[] {
  return [...declaredBy(asRecord(nodeOf(parse(text), type)))].toSorted();
}

const CORE_RUN = "import { run } from '@better-effect/core';\nexport const f = (x) => run(x);\n";
const OWN_RUN = 'function run(value) { return value; }\nexport const f = (x) => run(x);\n';

describe('lint/frozen-tables', () => {
  for (const [name, table] of TABLES) {
    it(`[MS-09] ${name} is deeply frozen`, () => {
      expect(isDeeplyFrozen(table)).toBe(true);
    });
  }

  it('[MS-09] the shared no-duplicate-error-name rule object is frozen', () => {
    expect(Object.isFrozen(noDuplicateErrorNameRule)).toBe(true);
  });

  it('[MS-09] pushing onto a frozen table throws a TypeError', () => {
    try {
      expect(() => Reflect.apply(Array.prototype.push, BE_PACKAGES, ['other'])).toThrow(TypeError);
    } finally {
      if (BE_PACKAGES.at(-1) === 'other') Reflect.apply(Array.prototype.pop, BE_PACKAGES, []);
    }
  });

  it('[MS-09][regression] scaled keeps simple operands bare and wraps the others', () => {
    expect(scaledText('n', 1_000)).toBe('n * 1_000');
    expect(scaledText('a.b', 1_000)).toBe('a.b * 1_000');
    expect(scaledText('f()', 1_000)).toBe('f() * 1_000');
    expect(scaledText('this', 1_000)).toBe('this * 1_000');
    expect(scaledText("'x'", 1_000)).toBe("'x' * 1_000");
    expect(scaledText('a + b', 1_000)).toBe('(a + b) * 1_000');
    expect(scaledText('c ? a : b', 1_000)).toBe('(c ? a : b) * 1_000');
  });

  it('[MS-09][regression] scaled folds a number literal and leaves a multiplier of one alone', () => {
    expect(scaledText('2', 1_000)).toBe('2_000');
    expect(scaledText('0.0001', 1_000)).toBe('0.0001 * 1_000');
    expect(scaledText('a + b', 1)).toBe('a + b');
  });

  it('[MS-09][regression] declaredBy reads the parameters of the three function kinds', () => {
    expect(declaredIn('function f(a, { b }, ...c) {}', 'FunctionDeclaration')).toStrictEqual([
      'a',
      'b',
      'c',
    ]);
    expect(declaredIn('const g = function named(x) {};', 'FunctionExpression')).toStrictEqual([
      'named',
      'x',
    ]);
    expect(declaredIn('const h = (p, [q]) => 1;', 'ArrowFunctionExpression')).toStrictEqual([
      'p',
      'q',
    ]);
  });

  it('[MS-09][regression] declaredBy reads the declarations of the four body kinds', () => {
    expect(
      declaredIn('const a = 1; function f() {} class K {} export const e = 2;', 'Program'),
    ).toStrictEqual(['K', 'a', 'e', 'f']);
    expect(declaredIn('if (c) { const x = 1; let y = 2; }', 'BlockStatement')).toStrictEqual([
      'x',
      'y',
    ]);
    expect(declaredIn('class C { static { const s = 1; } }', 'StaticBlock')).toStrictEqual(['s']);
    expect(
      declaredIn('namespace N { export const m = 1; const n = 2; }', 'TSModuleBlock'),
    ).toStrictEqual(['m', 'n']);
  });

  it('[MS-09][regression] declaredBy gives nothing for a node that is not a scope', () => {
    expect(declaredIn('foo;', 'Identifier')).toStrictEqual([]);
  });

  it('[MS-10][regression] typeofRoots gives the same roots on every call', () => {
    const type = 'ReturnType<typeof svc.load> | typeof other';
    expect(typeofRoots(type)).toStrictEqual(['svc', 'other']);
    expect(typeofRoots(type)).toStrictEqual(['svc', 'other']);
    expect(typeofRoots('string')).toStrictEqual([]);
  });

  it('[MS-11][regression] emittedName agrees on two calls for one source', () => {
    const { sourceCode } = parse('const op = 1;');
    expect(emittedName(sourceCode, 'op')).toBe('opOp');
    expect(emittedName(sourceCode, 'op')).toBe('opOp');
    expect(emittedName(sourceCode, 'run')).toBe('run');
  });

  it('[MS-11][regression] declaredNames agrees on two calls and differs between sources', () => {
    const first = parse('const a = 1;').sourceCode;
    const second = parse('const b = 2;').sourceCode;
    expect([...declaredNames(first)]).toStrictEqual(['a']);
    expect([...declaredNames(first)]).toStrictEqual(['a']);
    expect([...declaredNames(second)]).toStrictEqual(['b']);
  });

  it('[MS-11][regression] coreCalleeOf agrees on two calls and reads the binding of each source', () => {
    const core = parse(CORE_RUN);
    const own = parse(OWN_RUN);
    const coreCall = asRecord(nodeOf(core, 'CallExpression', 'run(x)'))['callee'];
    const ownCall = asRecord(nodeOf(own, 'CallExpression', 'run(x)'))['callee'];
    expect(coreCalleeOf(core.sourceCode)(coreCall)).toBe('run');
    expect(coreCalleeOf(core.sourceCode)(coreCall)).toBe('run');
    expect(coreCalleeOf(own.sourceCode)(ownCall)).toBeUndefined();
    expect(coreCalleeOf(own.sourceCode)(ownCall)).toBeUndefined();
  });

  it('[MS-11][regression] hasPendingInnerUse agrees on two calls, with and without the callee', () => {
    const parsed = parse(
      "import { Effect } from 'effect';\nconst a = Effect.catchTags(Effect.succeed(1), {});\nconst b = Effect.succeed(1);\n",
    );
    const bindings = collectEffectBindings(parsed.program);
    const pending = nodeOf(parsed, 'CallExpression', 'Effect.catchTags(Effect.succeed(1), {})');
    const plain = nodeOf(parsed, 'CallExpression', 'Effect.succeed(1)');
    expect(hasPendingInnerUse(pending, bindings)).toBe(true);
    expect(hasPendingInnerUse(pending, bindings)).toBe(true);
    expect(hasPendingInnerUse(plain, bindings)).toBe(false);
    expect(hasPendingInnerUse(plain, bindings)).toBe(false);
    expect(hasPendingInnerUse(plain, bindings, true)).toBe(true);
    expect(hasPendingInnerUse(plain, bindings, true)).toBe(true);
  });
});
